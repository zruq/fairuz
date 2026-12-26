/**
 * Where the beats of the Aria are, two to each quarter note, as Kimiko Ishizaka plays them. They were
 * found in the recording once, by where notes are struck about as far apart as before. Beside a
 * metronome she would be up to 0.9 seconds off.
 *
 * From one to the next in steps of 20 ms, less 22 of them, as a digit in base 36.
 */
const STEPS =
  'fga9ijbajjjjcbekc9cdcfkiigghgbbjjc9efecbjgfhfccbkkhhihacccdcjfeacfdegcfhacehdd39edglkbeg' +
  'dfkhggnefffeihdenld9nmgfb9ajedbbfegnikfflmebhhd9fdfdahhhgnjjdffhimnabcegelgbacfeedcficcf' +
  'hcb5bffhnnaffeejhhglffeghacbbddcfghefakkcfgehgijchehcgifgdhgfdgegfdhffhecddfdcbeedfdeeec' +
  'efccfeefdefefdeeffigdefef0did6deedfnokjbbeccgehgdhekbheghffjehfgbgjdfggfeeffgfdgfhggdjje' +
  'feebfdffceeddedfeeefeefefeedgfhieffgj2gfg7lkjgffefff';
/** In seconds from the start of the recording. */
export const BEATS = [0.28];
for (const step of STEPS) {
  BEATS.push(BEATS.at(-1)! + (Number.parseInt(step, 36) + 22) / 50);
}
