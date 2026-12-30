import type { LaidOut } from '../documents/laid-out.ts';
import { readSpeakerNotes, type SpeakerNotes } from '../documents/speaker-notes.ts';
import type { OfficeConverter } from './convert.ts';

/** The formats that PowerPoint has saved in since 2007, which are the same inside. */
const IS_PPTX = /^\.(?:pptx|ppsx|pptm)$/;
/** They are zips. An older file that was only given the new ending is not. */
const ZIP = Buffer.from('PK');

/** Turns slides and Word files into pages, and older tables into what Fairuz reads itself. */
export class OfficePages {
  private readonly converter: OfficeConverter;
  private readonly laidOut: LaidOut;

  constructor(converter: OfficeConverter, laidOut: LaidOut) {
    this.converter = converter;
    this.laidOut = laidOut;
  }

  async word(bytes: Buffer, ending: string): Promise<Buffer> {
    return this.converter.convert(bytes, ending, 'pdf');
  }

  /** The values stay what they are: LibreOffice works out nothing again when it opens a file. */
  async table(bytes: Buffer, ending: string): Promise<Buffer> {
    return this.converter.convert(bytes, ending, 'xlsx');
  }

  /** A slide a page, with what the speaker wrote about it below. */
  async slides(bytes: Buffer, ending: string): Promise<Buffer> {
    const pages = await this.converter.convert(bytes, ending, 'pdf');
    const notes = await this.notesIn(bytes, ending);
    return notes?.notes.size ? this.laidOut.putUnderSlides(pages, notes) : pages;
  }

  /** Null when they cannot be read: the slides are worth having without them. */
  private async notesIn(bytes: Buffer, ending: string): Promise<SpeakerNotes | null> {
    try {
      const isPptx = IS_PPTX.test(ending) && bytes.subarray(0, 2).equals(ZIP);
      // Other formats keep their notes each in its own way; LibreOffice knows them all.
      return readSpeakerNotes(isPptx ? bytes : await this.converter.convert(bytes, ending, 'pptx'));
    } catch (err) {
      if (this.converter.isClosed) throw err;
      console.warn('[fairuz] notes left out: they cannot be read', err);
      return null;
    }
  }

  close(): Promise<void> {
    return this.converter.close();
  }
}
