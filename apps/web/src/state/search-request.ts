import { create } from 'zustand';

/** Something to look up, asked for from elsewhere than the search itself: a step of a study plan. */
export const useSearchRequest = create<{ words: string | null }>()(() => ({ words: null }));

export const requestSearch = (words: string) => useSearchRequest.setState({ words });
