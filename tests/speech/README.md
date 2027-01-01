# Real speech for the tests

`he.webm` and `en.webm` are three sentences each, read aloud by volunteers, with a second and a half of silence between them.
`said.json` says what is said and when each sentence starts and ends. That was measured from the loudness of the sound, so it does
not depend on the engine that is tested.

The recordings are from [FLEURS](https://huggingface.co/datasets/google/fleurs) by Google (Conneau et al., 2022), licensed under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). They were trimmed, made equally loud and joined.

`heard.json` is what the real models answered for these recordings. The tests in CI play it back, so they need no download. To ask
the models again, run `npm run test:speech` (see CONTRIBUTING.md).
