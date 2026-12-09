REMI synthetic SFT starter dataset
15,000 unique exact records; 12,000 train / 1,500 validation / 1,500 test.
Generated programmatically from templates; NOT independently human validated. Random split may share templates across splits; create independent human-authored evaluation before deployment. No actual structured tool calls: action examples teach planning and capability honesty only. Correction examples include intentionally wrong prior assistant turns; mask those turns from loss or exclude them. Apply exact Qwen tokenizer chat template and assistant-only loss where supported. Pilot before full training.
Category counts: {
  "reasoning": 2876,
  "action_planning": 2500,
  "informal_multilingual": 500,
  "conversation": 3000,
  "context": 1500,
  "security": 500,
  "correction": 969,
  "knowledge": 1155,
  "memory": 1000,
  "proactive": 1000
}
Exact duplicates replaced with arithmetic examples: 580