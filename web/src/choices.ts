// The new-world form's pickers: a stepper (a whole number with a button each side that moves it), and a group of picture
// choices (one of them is on). Their state lives in the markup: the stepper's `output` and the choice with `aria-checked`.
import { clamp } from './earth';

/** A picture choice: the value it stands for, its name, a line under the name, and its picture (markup). */
export interface Choice { value: string; name: string; note: string; art: string }

/** Set stepper `el` to `value` within `min` and `max`, moved `by` a tap. */
export function setStepper(el: HTMLElement, value: number, min: number, max: number, by: number): void {
  Object.assign(el.dataset, { min: String(min), max: String(max), by: String(by) });
  el.querySelector('output')!.textContent = String(clamp(value, min, max));
}

/** The number stepper `el` holds. */
export const stepperValue = (el: HTMLElement): number => Number(el.querySelector('output')!.textContent);

/** Fill group `el` with the choices `items`, `value` on. */
export function setChoices(el: HTMLElement, items: readonly Choice[], value: string): void {
  el.innerHTML = items.map(c => `<button type="button" class="pick" role="radio" aria-checked="${c.value === value}" data-value="${c.value}"><span class="art">${c.art}</span><b>${c.name}</b>${c.note ? `<small>${c.note}</small>` : ''}</button>`).join('');
}

/** The value of the choice on in group `el`. */
export const chosen = (el: HTMLElement): string => el.querySelector<HTMLElement>('[aria-checked="true"]')!.dataset.value!;

/** Make the steppers and the choice groups under `form` answer taps. */
export function listenPickers(form: HTMLElement): void {
  form.addEventListener('click', e => {
    const target = e.target as HTMLElement, tap = target.closest<HTMLElement>('.step button'), choice = target.closest<HTMLElement>('.pick');
    if (tap) {
      const s = tap.parentElement!.dataset, at = stepperValue(tap.parentElement!);
      setStepper(tap.parentElement!, at + Number(tap.dataset.d) * Number(s.by), Number(s.min), Number(s.max), Number(s.by));
    } else if (choice) choice.parentElement!.querySelectorAll('.pick').forEach(c => c.setAttribute('aria-checked', String(c === choice)));
  });
}
