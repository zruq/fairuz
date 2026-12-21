import { z } from 'zod';

/** What the shell does with the text that is selected, or where the cursor is. */
export const TextCommandSchema = z.enum(['cut', 'copy', 'paste', 'selectAll']);
export type TextCommand = z.infer<typeof TextCommandSchema>;

/** A right click on text, a link or a picture, as the desktop shell tells it. */
export const TextMenuSchema = z.object({
  /** The word that was clicked, when it is underlined; suggestions come best first, often none. */
  misspelling: z.object({ word: z.string().min(1), suggestions: z.array(z.string()) }).nullable(),
  /** The address of the web page a link leads to. */
  link: z.string().nullable(),
  /** Where the picture that was clicked is loaded from. */
  picture: z.string().nullable(),
  /** In a text field. Words anywhere else can only be copied. */
  isField: z.boolean(),
  /** What would do something now: nothing is cut while nothing is selected. */
  can: z.array(TextCommandSchema),
  /** Where in the window, in CSS pixels. */
  x: z.number(),
  y: z.number(),
  /** Asked for with the menu key, not the mouse. */
  isByKeyboard: z.boolean(),
});
export type TextMenu = z.infer<typeof TextMenuSchema>;
