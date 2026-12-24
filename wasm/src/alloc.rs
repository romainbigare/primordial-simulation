//! The allocator of the page's core: each thread keeps the small blocks it frees, by size, and takes them again without a
//! lock; the rest is the system's (dlmalloc, Lea 1996), whose one lock every thread of the pool would else wait for.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::UnsafeCell;
use std::ptr::null_mut;

/// Bytes a size class is larger than the one before; a block is aligned to as much at most.
const STEP: usize = 16;
/// Size classes: the largest block kept is `STEP * CLASSES` bytes.
const CLASSES: usize = 64;
/// Bytes of a class a thread keeps at most: one thread may free what another makes, and must give it back. A pass over
/// the cells makes some hundreds of blocks of a size and frees them together.
const KEPT_BYTES: usize = 1 << 16;

/// The blocks of one class a thread keeps: the first, which holds the address of the next, and their count.
#[derive(Clone, Copy)]
struct Kept {
    first: *mut u8,
    count: u32,
}

thread_local! {
    static KEEPS: UnsafeCell<[Kept; CLASSES]> = const { UnsafeCell::new([Kept { first: null_mut(), count: 0 }; CLASSES]) };
}

pub struct Alloc;

/// The class of a block of `layout`; none for one that is the system's alone.
#[inline(always)]
fn class(layout: &Layout) -> Option<usize> {
    let class = layout.size().wrapping_sub(1) / STEP;
    (class < CLASSES && layout.align() <= STEP).then_some(class)
}

/// The layout of a block of class `class`.
fn whole(class: usize) -> Layout {
    unsafe { Layout::from_size_align_unchecked((class + 1) * STEP, STEP) }
}

// Every block of a class is made and given back with the layout of its class (`whole`), so a kept block fits any ask of
// its class, and only the thread that keeps a list reads or writes it.
unsafe impl GlobalAlloc for Alloc {
    #[inline]
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let Some(class) = class(&layout) else { return System.alloc(layout) };
        KEEPS.with(|keeps| {
            let kept = &mut (*keeps.get())[class];
            if kept.first.is_null() {
                return System.alloc(whole(class));
            }
            let block = kept.first;
            *kept = Kept { first: block.cast::<*mut u8>().read(), count: kept.count - 1 };
            block
        })
    }

    #[inline]
    unsafe fn dealloc(&self, block: *mut u8, layout: Layout) {
        let Some(class) = class(&layout) else { return System.dealloc(block, layout) };
        KEEPS.with(|keeps| {
            let kept = &mut (*keeps.get())[class];
            if kept.count as usize * (class + 1) * STEP >= KEPT_BYTES {
                return System.dealloc(block, whole(class));
            }
            block.cast::<*mut u8>().write(kept.first);
            *kept = Kept { first: block, count: kept.count + 1 };
        })
    }

    #[inline]
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if class(&layout).is_none() {
            return System.alloc_zeroed(layout);
        }
        let block = self.alloc(layout);
        if !block.is_null() {
            block.write_bytes(0, layout.size());
        }
        block
    }

    #[inline]
    unsafe fn realloc(&self, block: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let grown = Layout::from_size_align_unchecked(size, layout.align());
        match (class(&layout), class(&grown)) {
            (None, None) => System.realloc(block, layout, size),
            (was, is) if was == is => block,
            _ => {
                let new = self.alloc(grown);
                if !new.is_null() {
                    new.copy_from_nonoverlapping(block, layout.size().min(size));
                    self.dealloc(block, layout);
                }
                new
            }
        }
    }
}
