//! The page's shaders, written in WGSL (`web/shaders/`), checked and translated for the map's renderer
//! (`web/src/gpu.ts`, `gpu-webgl2.ts`): WebGL2 reads the GLSL ES 3.00 that naga (the shader translator of the wgpu
//! project) writes from it. A program is `web/shaders/<name>.wgsl` with the files of `web/shaders/lib/` its first
//! line names (`// uses: a.wgsl b.wgsl`) before it, and the entry points `vs` and `fs` (`vs`: that of `lib/quad.wgsl` unless
//! the program's own text holds one).
//!
//! A program may be made in variants that leave parts out. Its second lines name the parts (`// part NAME: FILES = TWINS`: the
//! files of `lib/` that hold a part's code, and the files of its neutral twins, the same functions returning what the part
//! adds nowhere) and the variants (`// variant NAME: PARTS`: the parts it leaves out): the variant is program `<program>_<NAME>`,
//! made of the program's text with each left out part's files replaced by its twins. Each program is written with the parts it
//! leaves out (`without`) and the program it is a variant of (`of`).
//!
//! `ew-shade layout SHADERS_DIR LAYOUT.ts` writes the numbers both languages hold (`layout`).
//!
//! `ew-shade SHADERS_DIR OUT.json` writes, for each program: its GLSL vertex and fragment shaders (each with only what its entry
//! point reaches); the targets its
//! fragment stage draws into at once; and where
//! WebGL2 finds each of its bindings (group, binding): the name of each uniform block, and of each sampler with the
//! texture and the sampler it pairs (GLSL has no separate samplers).

mod layout;

use naga::back::glsl;
use naga::valid::{Capabilities, ValidationFlags, Validator};
use naga::{Handle, Module, ShaderStage};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::{env, fs, path::Path, process::ExitCode};

/// The line that names the files of `lib/` a program reads, before its own text.
const USES: &str = "// uses:";
/// The file of `lib/` that holds the vertex stage of a program that fills the draw's rectangle: put after the files a program
/// uses, for each whose own text holds no vertex stage (a line that starts with `VERTEX`).
const QUAD: &str = "quad.wgsl";
const VERTEX: &str = "@vertex";
/// The file of `lib/` that holds the numbers the page's two languages share (`layout`): put before the files a program uses.
const LAYOUT: &str = "layout.wgsl";
/// The lines that name a program's parts (`// part NAME: FILES = TWINS`) and its variants (`// variant NAME: PARTS`).
const PART: &str = "// part ";
const VARIANT: &str = "// variant ";

/// A part of a program: the files of `lib/` that hold its code and the files of its neutral twins.
struct Part {
    name: String,
    files: Vec<String>,
    twins: Vec<String>,
}

/// A variant of a program: its name and the parts it leaves out.
struct Variant {
    name: String,
    without: Vec<String>,
}

/// The parts and the variants `own` (the text of a program's file) names.
fn parts_of(name: &str, own: &str) -> Result<(Vec<Part>, Vec<Variant>), String> {
    let (mut parts, mut variants) = (Vec::new(), Vec::new());
    for line in own.lines() {
        if let Some(rest) = line.strip_prefix(PART) {
            let (head, twins) = rest.split_once('=').ok_or(format!("{name}: \"{PART}{rest}\" has no `=`"))?;
            let (part, files) = head.split_once(':').ok_or(format!("{name}: \"{PART}{rest}\" has no `:`"))?;
            let words = |s: &str| s.split_whitespace().map(String::from).collect::<Vec<_>>();
            parts.push(Part { name: part.trim().into(), files: words(files), twins: words(twins) });
        } else if let Some(rest) = line.strip_prefix(VARIANT) {
            let (variant, left) = rest.split_once(':').ok_or(format!("{name}: \"{VARIANT}{rest}\" has no `:`"))?;
            variants.push(Variant { name: variant.trim().into(), without: left.split_whitespace().map(String::from).collect() });
        }
    }
    for v in &variants {
        if let Some(missing) = v.without.iter().find(|w| !parts.iter().any(|p| &p.name == *w)) {
            return Err(format!("{name}: variant {} leaves out {missing}, which is no part", v.name));
        }
    }
    Ok((parts, variants))
}

/// The program in `dir` named `name` (the file `<file>.wgsl`) with the parts `without` left out: its own text with the files of
/// `lib/` it uses before it, each left out part's files replaced by its twins. Its first line must name the files (`USES`), and no
/// other line may.
fn source(dir: &Path, file: &str, without: &[String]) -> Result<String, String> {
    let name = file;
    let own = fs::read_to_string(dir.join(format!("{name}.wgsl"))).map_err(|e| format!("{name}: {e}"))?;
    let uses = own.lines().next().and_then(|l| l.strip_prefix(USES)).ok_or(format!("{name}: its first line is not \"{USES}\""))?;
    if own.lines().skip(1).any(|l| l.starts_with(USES)) {
        return Err(format!("{name}: \"{USES}\" past its first line"));
    }
    let (parts, _) = parts_of(name, &own)?;
    let mut files: Vec<String> = uses.split_whitespace().map(String::from).collect();
    for part in parts.iter().filter(|p| without.contains(&p.name)) {
        files.retain(|f| !part.files.contains(f));
        files.extend(part.twins.iter().cloned());
    }
    let mut text = String::new();
    for lib in std::iter::once(LAYOUT).chain(files.iter().map(String::as_str)) {
        text += &fs::read_to_string(dir.join("lib").join(lib)).map_err(|e| format!("{name}: {lib}: {e}"))?;
        text.push('\n');
    }
    if !own.lines().any(|l| l.starts_with(VERTEX)) {
        text += &fs::read_to_string(dir.join("lib").join(QUAD)).map_err(|e| format!("{name}: {QUAD}: {e}"))?;
        text.push('\n');
    }
    Ok(text + &own)
}

/// The (group, binding) of a global, as JSON; refused in any group but 0 (the page binds by binding alone,
/// web/src/gpu-webgl2.ts).
fn binding(module: &Module, h: Handle<naga::GlobalVariable>) -> Result<Value, String> {
    match module.global_variables[h].binding.as_ref() {
        None => Ok(Value::Null),
        Some(b) if b.group != 0 => Err(format!("binding {} in group {}: the page binds group 0 alone", b.binding, b.group)),
        Some(b) => Ok(json!([b.group, b.binding])),
    }
}

/// The texture units a program may read on every WebGL2 device (`MAX_TEXTURE_IMAGE_UNITS` is at least this by the
/// standard, and phones give no more): the page puts each GLSL sampler on a unit of its own (web/src/gpu-webgl2.ts).
const TEXTURE_UNITS_MOST: usize = 16;

/// The GLSL ES 3.00 of entry point `entry` (stage `stage`) and where WebGL2 finds its bindings; refused where it reads
/// more textures than `TEXTURE_UNITS_MOST`.
fn glsl_of(
    module: &Module,
    info: &naga::valid::ModuleInfo,
    stage: ShaderStage,
    entry: &str,
    binds: &mut Map<String, Value>,
) -> Result<String, String> {
    let options = glsl::Options {
        version: glsl::Version::Embedded { version: 300, is_webgl: true },
        writer_flags: glsl::WriterFlags::empty(),
        binding_map: Default::default(),
        zero_initialize_workgroup_memory: false,
    };
    let pipeline = glsl::PipelineOptions { shader_stage: stage, entry_point: entry.into(), multiview: None };
    let mut out = String::new();
    let mut writer =
        glsl::Writer::new(&mut out, module, info, &options, &pipeline, Default::default()).map_err(|e| format!("{entry}: {e}"))?;
    let reflection = writer.write().map_err(|e| format!("{entry}: {e}"))?;
    if reflection.texture_mapping.len() > TEXTURE_UNITS_MOST {
        return Err(format!(
            "{entry}: reads {} textures, more than the {TEXTURE_UNITS_MOST} units every WebGL2 device has",
            reflection.texture_mapping.len()
        ));
    }
    for (h, name) in &reflection.uniforms {
        binds.insert(name.clone(), json!({ "uniform": binding(module, *h).map_err(|e| format!("{entry}: {e}"))? }));
    }
    for (name, m) in &reflection.texture_mapping {
        let sampler = m.sampler.map_or(Ok(Value::Null), |s| binding(module, s)).map_err(|e| format!("{entry}: {e}"))?;
        binds.insert(
            name.clone(),
            json!({ "texture": binding(module, m.texture).map_err(|e| format!("{entry}: {e}"))?, "sampler": sampler }),
        );
    }
    Ok(out)
}

/// The targets the entry point `fs` of `module` draws into at once: one for a colour, or a struct's members that each
/// name a location.
fn targets_of(module: &Module) -> Result<usize, String> {
    let fs = module.entry_points.iter().find(|e| e.name == "fs").ok_or("no entry point fs")?;
    let result = fs.function.result.as_ref().ok_or("fs returns nothing")?;
    Ok(match &module.types[result.ty].inner {
        naga::TypeInner::Struct { members, .. } => {
            members.iter().filter(|m| matches!(m.binding, Some(naga::Binding::Location { .. }))).count()
        }
        _ => 1,
    })
}

/// The module with only entry point `entry` and what it reaches: every function, constant, type and global the entry
/// point does not read is dropped (a program joins many files of `lib/`, and each stage reads a part of them), and the
/// result is validated again.
fn reachable(module: &Module, entry: &str) -> Result<(Module, naga::valid::ModuleInfo), String> {
    let mut stage = module.clone();
    stage.entry_points.retain(|e| e.name == entry);
    naga::compact::compact(&mut stage, naga::compact::KeepUnused::No);
    let info = Validator::new(ValidationFlags::all(), Capabilities::empty()).validate(&stage).map_err(|e| format!("{entry}: {e}"))?;
    Ok((stage, info))
}

/// Program `name` in `dir`, checked and translated.
fn program(dir: &Path, entry: &Entry) -> Result<Value, String> {
    let name = entry.name.as_str();
    let wgsl = source(dir, &entry.file, &entry.without)?;
    let module = naga::front::wgsl::parse_str(&wgsl).map_err(|e| e.emit_to_string_with_path(&wgsl, &format!("{name}.wgsl")))?;
    Validator::new(ValidationFlags::all(), Capabilities::empty())
        .validate(&module)
        .map_err(|e| e.emit_to_string_with_path(&wgsl, &format!("{name}.wgsl")))?;
    let mut binds = Map::new();
    let (vs, vs_info) = reachable(&module, "vs").map_err(|e| format!("{name}: {e}"))?;
    let vertex = glsl_of(&vs, &vs_info, ShaderStage::Vertex, "vs", &mut binds).map_err(|e| format!("{name}: {e}"))?;
    let (fs, fs_info) = reachable(&module, "fs").map_err(|e| format!("{name}: {e}"))?;
    let fragment = glsl_of(&fs, &fs_info, ShaderStage::Fragment, "fs", &mut binds).map_err(|e| format!("{name}: {e}"))?;
    let targets = targets_of(&module).map_err(|e| format!("{name}: {e}"))?;
    Ok(json!({ "vertex": vertex, "fragment": fragment, "binds": binds, "targets": targets, "of": entry.file, "without": entry.without }))
}

/// A program the page asks for by `name`: made of the file `file`, with the parts `without` left out.
struct Entry {
    name: String,
    file: String,
    without: Vec<String>,
}

/// The programs in `dir`, in order: each file `<name>.wgsl` as the program `<name>`, then the variants it names as `<name>_<variant>`.
fn program_names(dir: &Path) -> Result<Vec<Entry>, String> {
    let mut files: Vec<String> = fs::read_dir(dir)
        .map_err(|e| format!("{}: {e}", dir.display()))?
        .filter_map(|e| e.ok()?.file_name().to_str()?.strip_suffix(".wgsl").map(String::from))
        .collect();
    files.sort();
    let mut all = Vec::new();
    for file in files {
        let own = fs::read_to_string(dir.join(format!("{file}.wgsl"))).map_err(|e| format!("{file}: {e}"))?;
        let (_, variants) = parts_of(&file, &own)?;
        all.push(Entry { name: file.clone(), file: file.clone(), without: Vec::new() });
        all.extend(variants.into_iter().map(|v| Entry { name: format!("{file}_{}", v.name), file: file.clone(), without: v.without }));
    }
    Ok(all)
}

/// The names of the global variables of every program in `dir` that have a binding, each with its binding number
/// (the page binds by this number alone: group 0). The same name must hold the same number in every program.
fn bindings(dir: &Path) -> Result<BTreeMap<String, u32>, String> {
    let mut found: BTreeMap<String, u32> = BTreeMap::new();
    for entry in program_names(dir)? {
        let name = entry.name;
        let wgsl = source(dir, &entry.file, &entry.without)?;
        let module = naga::front::wgsl::parse_str(&wgsl).map_err(|e| e.emit_to_string_with_path(&wgsl, &format!("{name}.wgsl")))?;
        for (_, global) in module.global_variables.iter() {
            let (Some(var), Some(b)) = (global.name.as_ref(), global.binding.as_ref()) else { continue };
            if *found.entry(var.clone()).or_insert(b.binding) != b.binding {
                return Err(format!("{name}: `{var}` is bound at {} here and at {} in another program", b.binding, found[var]));
            }
        }
    }
    Ok(found)
}

/// The uniform buffer slots a WebGL2 context has on every device (`MAX_UNIFORM_BUFFER_BINDINGS` is at least this by the
/// standard, and Apple's GPUs give no more): the page gives each binding number any program reads a uniform block at a
/// slot of its own (web/src/gpu-webgl2.ts `uniformSlots`).
const UNIFORM_SLOTS_MOST: usize = 24;

/// Every program in `dir`, by name; refused where the programs read uniform blocks at more binding numbers than
/// `UNIFORM_SLOTS_MOST`.
fn programs(dir: &Path) -> Result<Map<String, Value>, String> {
    let all: Map<String, Value> =
        program_names(dir)?.into_iter().map(|entry| Ok((entry.name.clone(), program(dir, &entry)?))).collect::<Result<_, String>>()?;
    let uniforms: std::collections::BTreeSet<i64> =
        all.values().filter_map(|p| p["binds"].as_object()).flat_map(|b| b.values().filter_map(|v| v["uniform"][1].as_i64())).collect();
    if uniforms.len() > UNIFORM_SLOTS_MOST {
        return Err(format!(
            "the programs read uniform blocks at {} binding numbers, more than the {UNIFORM_SLOTS_MOST} slots every WebGL2 device has",
            uniforms.len()
        ));
    }
    Ok(all)
}

/// Writes the layout file of the shaders (`dir`/lib/layout.wgsl, first, as the programs read it) and the page's (`ts`).
fn write_layout(dir: &Path, ts: &Path) -> Result<(), String> {
    let wgsl = dir.join("lib").join(LAYOUT);
    fs::write(&wgsl, layout::wgsl()).map_err(|e| format!("{}: {e}", wgsl.display()))?;
    fs::write(ts, layout::typescript(&bindings(dir)?)).map_err(|e| format!("{}: {e}", ts.display()))
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    let written = match &args[1..] {
        [dir, out] => {
            programs(Path::new(dir)).and_then(|all| fs::write(out, Value::Object(all).to_string()).map_err(|e| format!("{out}: {e}")))
        }
        [cmd, dir, ts] if cmd == "layout" => write_layout(Path::new(dir), Path::new(ts)),
        _ => {
            eprintln!("usage: ew-shade SHADERS_DIR OUT.json\n       ew-shade layout SHADERS_DIR LAYOUT.ts");
            return ExitCode::FAILURE;
        }
    };
    match written {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A stage keeps the functions and constants its entry point reaches and drops the others.
    #[test]
    fn a_stage_drops_what_it_does_not_reach() {
        let wgsl = "const unused = 3.0; const used = 2.0; fn spare() -> f32 { return unused; } fn helper() -> f32 { return used; } \
            @vertex fn vs() -> @builtin(position) vec4<f32> { return vec4<f32>(helper()); } \
            @fragment fn fs() -> @location(0) vec4<f32> { return vec4<f32>(1.0); }";
        let module = naga::front::wgsl::parse_str(wgsl).unwrap_or_else(|e| panic!("{e}"));
        let (vs, _) = reachable(&module, "vs").unwrap();
        assert_eq!((vs.functions.len(), vs.entry_points.len()), (1, 1));
        let (fs, _) = reachable(&module, "fs").unwrap();
        assert_eq!(fs.functions.len(), 0);
    }

    /// Every shader of the page is valid WGSL and translates to GLSL ES 3.00 for both stages.
    #[test]
    fn every_program_translates() {
        let all = programs(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../shaders")).unwrap_or_else(|e| panic!("{e}"));
        assert!(all.contains_key("earth") && all.contains_key("cover"));
        // The marks' program decides each mark's four words into four targets at once.
        assert_eq!(all["marks"]["targets"], json!(4));
        // The live map writes its colour, the two words of water motion and the plate's snow at once.
        assert_eq!(all["land"]["targets"], json!(4));
        assert_eq!(all["plates"]["targets"], json!(1));
        // The ground program's variants draw the same targets and read bindings the whole program reads.
        assert_eq!(all["land_dry"]["targets"], all["land"]["targets"]);
        assert_eq!(all["land_dry"]["of"], json!("land"));
        let whole = &all["land"]["binds"];
        assert!(all["land_dry"]["binds"].as_object().unwrap().keys().all(|k| whole.get(k).is_some()));
        for (name, p) in &all {
            for stage in ["vertex", "fragment"] {
                assert!(p[stage].as_str().is_some_and(|g| g.starts_with("#version 300 es")), "{name} {stage}");
            }
        }
    }

    /// The names of the functions `text` defines at the top of a line.
    fn functions(text: &str) -> std::collections::BTreeSet<String> {
        text.lines().filter_map(|l| l.strip_prefix("fn ")).filter_map(|l| l.split('(').next()).map(String::from).collect()
    }

    /// A part's twins define only functions the part's files define (a twin returns what the part adds nowhere: no function of its own), and a variant leaves out parts the program names.
    #[test]
    fn a_twin_defines_what_its_part_defines() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../shaders");
        let mut seen = 0;
        for entry in program_names(&dir).unwrap_or_else(|e| panic!("{e}")) {
            let own = fs::read_to_string(dir.join(format!("{}.wgsl", entry.file))).unwrap();
            let (parts, _) = parts_of(&entry.file, &own).unwrap_or_else(|e| panic!("{e}"));
            for part in &parts {
                let read =
                    |files: &[String]| files.iter().map(|f| fs::read_to_string(dir.join("lib").join(f)).unwrap()).collect::<String>();
                let (real, twin) = (functions(&read(&part.files)), functions(&read(&part.twins)));
                assert!(
                    twin.is_subset(&real),
                    "{}: part {}: twin functions {:?} are not the part's",
                    entry.file,
                    part.name,
                    twin.difference(&real).collect::<Vec<_>>()
                );
                seen += 1;
            }
        }
        assert!(seen > 0);
    }
}
