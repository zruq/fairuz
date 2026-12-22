import { z } from 'zod';

/**
 * What Fairuz reads with. The French model reads English as well as the English one does, and has
 * the accents of the other languages written like them. With the Arabic one it also reads Arabic,
 * and foreign words in it, but takes two to three times as long. Pages in other scripts stay
 * pictures.
 */
export const READ_WITH = { latin: 'fra', both: 'ara+fra' } as const;
export type ReadWith = keyof typeof READ_WITH;
export const MODELS = ['ara', 'fra'] as const;

/** In dots of the picture. */
export interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ReadRequest {
  id: number;
  pageNum: number;
  readWith: ReadWith;
  /** Leaves out what the file has as text: only what is in a picture is wanted. */
  onlyPictures: boolean;
  /** Only these lines of it, each as a block of its own in the answer. */
  areas?: readonly Area[];
}

/** From the process that reads. It has a file nobody has checked before it. */
export const ReadReplySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('opened'), sha256: z.string() }),
  /** The file is gone, or no PDF. */
  z.object({ type: z.literal('cannot_open'), message: z.string() }),
  /** Something of Fairuz's own is missing. */
  z.object({ type: z.literal('failed_to_start'), message: z.string() }),
  z.object({
    type: z.literal('read'),
    id: z.number(),
    /**
     * Tesseract's own: a row per word, with its place and how sure it is, and as a last column
     * whether it stands where the file has text.
     */
    table: z.string().max(20_000_000),
    width: z.number().positive(),
    height: z.number().positive(),
  }),
  z.object({ type: z.literal('failed'), id: z.number(), message: z.string() }),
]);
export type ReadReply = z.infer<typeof ReadReplySchema>;
