// The assistant's name, and how people wake it ("Hey Saathi", like "Hey Google").
// Browser-safe: the Family app's sign-up form listens for these words.
//
// To rename the assistant: change `name` and list how a speech recogniser may write
// the new name down (it often splits or misspells an Indian word).

export const ASSISTANT = {
  name: 'Saathi', // "companion" in Hindi and several Indian languages
  wakeWords: ['saathi', 'sathi', 'saathy', 'sathy', 'saati', 'sarthi', 'saarthi', 'sa thi', 'saa thi', 'sathiya', 'second voice'],
};
