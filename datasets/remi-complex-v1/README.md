# Remi complex-task training corpus v1

| Split | Examples | Purpose |
| --- | ---: | --- |
| Train | 10,000 | Supervised training |
| Validation | 440 | Tune and check progress |
| Test | 482 | Held-out evaluation, including 24 independently authored cases |

The [dataset archive](remi-complex-v1.tar.gz) contains the JSONL splits and [manifest](manifest.json), with a SHA-256 digest for each split. The training split combines 9,630 synthetic cases from 30 workflow families with 370 replay examples from the earlier RMT corpus. This includes 30 previously verified registry traces. Generated fixtures contain synthetic records, dates and amounts. The held-out split includes both fresh fixtures within the same task families and independently authored combinations kept outside training.

What the corpus covers:

- **Renewals** include department scope, revised date ranges, risk and due-date prioritisation, readiness and dependencies, and quote revisions.
- **Finance** includes partially paid invoices, deduplicating receipts, credits, discount and tax order, settlement evidence, and reversed payments.
- **Task execution** includes ambiguous record references, approvals limited to a specific draft or action, confirmed versus queued results, retrying only failed work, preserving a report’s figures across formats, and scheduling in the requested time zone.
- **Application guidance** includes Recovery Center, finance sync and invoice matching, safe report exports, import permissions, and delivery and approval states.
- **Coordination** includes handoffs, prerequisites, budgets, changes to earlier instructions, and questions whose answers depend on a previous reply.

The JSONL rows contain `messages`, `masked_assistant_indices`, provenance and stable IDs. Generated examples include required and forbidden facts for conservative answer checks. Historical assistant turns provide context without receiving training loss. Exact dialogue duplicate and label consistency checks pass. Shared generated templates can make generated holdout scores optimistic, so the independent cases are reported separately.

## Training and validation evidence

The [Qwen3.6 audit](qwen3.6-token-audit.json) validated every row against the pinned tokenizer and chat template. The training split contains **2,045,327 input tokens** and **409,226 supervised answer tokens**, with a maximum of 960 input tokens in one training example. With the previous DGX training rates documented in the runbook, a full pass is a multi-hour workload.

An offline five-domain task router trained on all 10,000 rows. It scored **421/440** on validation and **448/482** on the mixed test. It routed **12/24** independently authored cases correctly, so it stays an experimental classifier. It gives a task-domain prediction and does not grant permissions or execute tools. [Router evaluation](task-router-evaluation.json)

Production Qwen3.6 training requires a dedicated training device or an approved DGX service interruption. The tokenizer audit did not load the model weights.

### Local Qwen pilot

The local Qwen3-0.6B adapter completed 128 updates on 128 examples from this corpus. Answer-token loss on the same 25 held-out examples fell from 1.42 to 0.85. Strict fact checks on six independently authored tasks went from 0/6 to 1/6. The candidate carried forward the corrected handoff date and approval constraint, but still mishandled a year-boundary renewal filter and suggested using a receipt that belonged to a different invoice. It is an offline candidate.

[Pilot checkpoint manifest](../../ml/checkpoints/remi-complex-v1-local/run-manifest.json) · [Probe scores](../../ml/checkpoints/remi-complex-v1-local/probe-scores.json) · [Generated answers](../../ml/checkpoints/remi-complex-v1-local/candidate-probes.json)

### Full workstation runner

The workstation runner processes the entire 10,000-row split for one epoch on the local Qwen3-0.6B adapter. It updates LoRA weights in the final eight decoder layers. The 30 tool trajectories supply context for their final answers. The local run supervises answer tokens using the Qwen3-0.6B template.

The runner uses BF16 and saves resumable checkpoints. It hashes the fixed training order and rejects a resume if the dataset or training configuration differs. After training it verifies that the number of processed input tokens matches the one-epoch corpus audit. The GPU smoke test also resumed a partially completed epoch and checked that all input tokens were covered.

Run `scripts/train-remi-local-full.py --output <new-run-directory>` with CUDA-enabled PyTorch. To resume the same run, retain its arguments and add `--resume-from <run-directory>/checkpoint-<step>`.

### Completed 10,000-example workstation run

The local Qwen3-0.6B adapter completed one epoch in 834 optimizer steps. The trainer processed 2,023,101 input tokens, matching the corpus audit for this tokenizer. The checkpoint digest was verified, and the weights in exactly the eight selected decoder layers changed.

Answer-token loss on the 48-example held-out sample fell from 0.891 to 0.441. Validation loss moved from 1.066 to 1.086. On all 24 independently authored tasks, the starting and trained adapters each passed 1 strict fact check. The trained adapter still confused an accepted quote amount with settled payments and missed renewals overdue across a year boundary. The completed adapter is an offline training result.

[Completed run manifest](../../ml/checkpoints/remi-complex-v1-full-local/run-manifest.json) · [Independent evaluation](../../ml/checkpoints/remi-complex-v1-full-local/independent-24/probe-scores.json)

## Reproduce

```sh
python3 scripts/prepare-remi-complex-sft.py --output /tmp/remi-complex-rebuild
python3 scripts/train-remi-task-router.py \
  --dataset datasets/remi-complex-v1 \
  --output ml/checkpoints/remi-complex-v1-router-next
```

The generator replays the existing [RMT corpus](../remi-rmt-v1/README.md). Use the archive directly if you only need the training files. See the [production training runbook](../../docs/remi-qwen-sft-runbook.md) for the pinned Qwen checkpoint and evaluation path.
