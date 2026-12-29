/**
 * Words somebody takes from Ask HR to Speak up. Only in this browser page's memory: a reload or
 * another tab has nothing, and the server never sets it.
 */
let words = "";
export const carryWords = (text: string) => {
  if (typeof window !== "undefined") words = text;
};
export const carriedWords = () => words;
