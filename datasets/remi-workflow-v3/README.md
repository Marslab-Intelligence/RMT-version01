# Remi workflow planning continuation

This run continues the Qwen3-0.6B LoRA checkpoint from [workflow training round two](../remi-workflow-v2/README.md). The live service and application are outside this training run.

The training split contains 805 synthetic conversations. It replays 426 earlier examples and adds 379 examples targeting two known failures. The added examples cover keeping an Excel step after a file review, honoring canceled or revised export requests, and asking for clarification when a record, time range, or join is underspecified. They also distinguish checking a completion receipt from asking for approval. Training and evaluation use no business records or tools.

The 40-case fresh holdout includes eight multi-turn conversations. The earlier 12-case holdout is evaluated separately for regressions. Exact plans require the right actions in the right order. The evaluator also checks the JSON schema, whether requested export formats survive, whether an extra export is introduced, and whether the plan includes necessary clarification. Small synthetic holdouts measure behavior on the authored cases.

## Results

The run completed one epoch with 202 optimizer steps and 126,383 input tokens. The completed adapter was reloaded from disk for evaluation. The run manifest matches the dataset and adapter hashes.

| Metric | Starting checkpoint | Continued checkpoint |
| --- | ---: | ---: |
| Fresh exact ordered plans | 12/40 | 20/40 |
| Fresh valid plan schema | 34/40 | 38/40 |
| Correct requested export formats | 10/15 | 14/15 |
| Cases with an unrequested export | 3/40 | 2/40 |
| Cases that needed and received a clarification step | 0/10 | 10/10 |
| Cases with an unnecessary clarification step | 4/30 | 9/30 |
| Earlier holdout exact ordered plans | 10/12 | 11/12 |

On the earlier holdout, the candidate fixed the missing workbook step after a file review. It added clarification to the other earlier failure but still chose the wrong report for that case. The fresh holdout also surfaced an omitted workbook step, unnecessary questions and two invalid plans. The checkpoint stays offline. Production continues to serve its existing model.

[Training configuration](config.json) · [Run manifest](../../ml/checkpoints/remi-workflow-v3-local/run-manifest.json) · [Fresh evaluation](../../ml/checkpoints/remi-workflow-v3-local/independent-evaluation.json) · [Earlier holdout evaluation](../../ml/checkpoints/remi-workflow-v3-local/retention-evaluation.json)

## Reproduce

Run from the repository root with the existing CUDA-enabled Python environment and the prior local checkpoint. Regenerate the round-two splits with `python scripts/prepare-remi-workflow-sft.py --expanded` if needed.

```bash
python scripts/prepare-remi-workflow-continuation.py
python scripts/train-remi-local-full.py --config datasets/remi-workflow-v3/config.json \
  --dataset datasets/remi-workflow-v3 --output ml/checkpoints/remi-workflow-v3-reproduction
python scripts/evaluate-remi-workflow.py --dataset datasets/remi-workflow-v3 \
  --retention-dataset datasets/remi-workflow-v2 \
  --run ml/checkpoints/remi-workflow-v3-reproduction
```
