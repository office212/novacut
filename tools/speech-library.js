// The parts of Transformers.js that the speech engine uses. The whole library knows hundreds of models, and the
// editor needs two: Whisper, which listens, and M2M100, which translates. So they are taken from its sources.
import {
  MODEL_TYPES, MODEL_TYPE_MAPPING, MODEL_NAME_TO_CLASS_MAPPING, MODEL_CLASS_TO_NAME_MAPPING,
} from '../node_modules/@huggingface/transformers/src/models/modeling_utils.js';
import { WhisperForConditionalGeneration } from '../node_modules/@huggingface/transformers/src/models/whisper/modeling_whisper.js';
import { M2M100ForConditionalGeneration } from '../node_modules/@huggingface/transformers/src/models/m2m_100/modeling_m2m_100.js';

export { env } from '../node_modules/@huggingface/transformers/src/env.js';
export { WhisperTokenizer } from '../node_modules/@huggingface/transformers/src/models/whisper/tokenization_whisper.js';
export { WhisperFeatureExtractor } from '../node_modules/@huggingface/transformers/src/models/whisper/feature_extraction_whisper.js';
export { M2M100Tokenizer } from '../node_modules/@huggingface/transformers/src/models/m2m_100/tokenization_m2m_100.js';
export { WhisperForConditionalGeneration, M2M100ForConditionalGeneration };

// What the library’s own list of models says about them.
for (const [name, model] of Object.entries({ WhisperForConditionalGeneration, M2M100ForConditionalGeneration })) {
  MODEL_TYPE_MAPPING.set(name, MODEL_TYPES.Seq2Seq);
  MODEL_NAME_TO_CLASS_MAPPING.set(name, model);
  MODEL_CLASS_TO_NAME_MAPPING.set(model, name);
}
