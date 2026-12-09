# Remi document-intelligence training and integration report

## Scope

This work trains and evaluates the document-decision model and connects renewal intake to Remi chat. The attached master specification supplies context for the wider ingestion workflow. Smart Import handles parsing, preview and approved commits. The trained candidate remains offline.

## Verified model, licenses and hardware

| Component | Verified value |
| --- | --- |
| Served base | `nvidia/Qwen3.6-35B-A3B-NVFP4`, revision `1355db6a052410cfd62085d94b58866fd0f2c3c5` |
| Served adapter | `rmt-lora-v1`, rank 16, vLLM 0.27.1 |
| Upstream training base | `Qwen/Qwen3.6-35B-A3B`, revision `345d467b117d1fd5eda9b879a5988de9ae5f47a7` |
| Shared Qwen3.6 tokenizer SHA-256 | `5f9e4d4901a92b997e463c1f46055088b6cca5ca61a6522d1b9f64c4bb81cb42` |
| Upstream training Jinja SHA-256 | `1b8361565cc35d47551d342214cff341c0f1a9685ce529c7ce31de0ed3616248` |
| NVIDIA serving Jinja SHA-256 | `e84f32a23fdda27689f868aa4a1a5621f41133e51a48d7f3efcbea2839574259` |
| DGX Spark measured headroom | 12.3 GiB CUDA free and about 29 GiB host memory available during live serving |
| Local training device | RTX 3050 Laptop GPU, 4 GiB, CUDA-enabled PyTorch 2.11 with BF16 |

The tokenizer bytes match across the production and upstream snapshots. The two Jinja templates differ. Training compatibility uses the official upstream template and its assistant span markers. An eventual production comparison must exercise the actual NVIDIA serving template and JSON contract. The served adapter metadata identifies the upstream model family and leaves the historical upstream revision unset. The pinned upstream revision above is the audited training input rather than an inferred historical adapter revision.

The publisher model cards list Apache 2.0 for all three bases used here. Keep original notices with redistributed checkpoints. The existing Qwen3.6 BF16 LoRA runner requires about 79 GiB of free host and CUDA-accessible memory for the pinned text checkpoint and its working reserve. Hardware QLoRA support on a small probe does not establish compatibility for that full model. This run uses separate local BF16 LoRA weights and leaves the live DGX services available. [Upstream Qwen3.6 model card](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) · [NVIDIA NVFP4 model card](https://huggingface.co/nvidia/Qwen3.6-35B-A3B-NVFP4) · [Local Qwen3 base model card](https://huggingface.co/Qwen/Qwen3-0.6B)

## Data and contracts

The preparation script validated the input, target shape, scope of selected entities, missing-field lists, receipt and approval status, unique references, and counts for all 3,300 examples. It preserved the supplied 2,700/300/300 split. Shared templates make the synthetic test a regression check.

The adapted rows replace record and tax identifiers with session-scoped choices and tax-match indicators. Exact amounts, dates, receipts and record references are excluded from training input and targets. Synthetic records and deterministic workflow labels teach matching and decisions. Current customer, service, policy, duplicate and receipt information must come from authorised runtime retrieval.

`client_choice` resolves to `clients.id` in server-owned scoped candidates. `category_choice` resolves to the matching client's authorised `categories.id`. Import amounts use the Smart Import field `value`. Required fields and duplicate status come from the existing Smart Import preview. Invoice decisions are advisory; the renewal import does not issue invoices. A model's decision to preview returns only a suggestion. The server independently checks scope, approval, actual preview status and verified receipts before representing workflow outcomes.

The 30 independent post-extraction scenarios include follow-ups, blocked records, duplicate reviews, ambiguous services, missing Smart Import fields, and false completion claims. Two fixtures are further-redacted factual excerpts from publicly released transaction documents. The third is a publisher's example invoice. All remain in evaluation only. They are not tenant documents or a benchmark of OCR and parser quality. [Texas Secretary of State purchase order](https://www.sos.texas.gov/sites/default/files/form-library/documents/307-8-00305-redacted.pdf) · [Mobile County transaction invoice](https://www.mobilecountyal.gov/uploads/InvoiceExamples.pdf#page=3) · [Arkansas education department example invoice](https://dese.ade.arkansas.gov/Files/2._Presentation_Contracting_with_Food_Service_Management_Companies_SY_2026-2027_CNU.pdf#page=9)

[Dataset audit](audit.json) · [Pinned-tokenizer audit](qwen3.6-token-audit.json) · [Training configuration](config.json) · [Advice schema](../../server/agent/documentAdvice.schema.json) · [Read-only review gate](../../server/agent/documentAdvice.js)

## Training and evaluation commands

From the repository root, with the supplied corpus and a CUDA-enabled training environment:

```sh
python scripts/prepare-remi-document-sft.py
python scripts/prepare-remi-document-eval.py
python scripts/train-remi-local-full.py --config datasets/remi-document-v1/config.json \
  --dataset datasets/remi-document-v1 --output ml/checkpoints/remi-document-local-next
python scripts/evaluate-remi-document.py --dataset datasets/remi-document-v1 \
  --candidate ml/checkpoints/remi-document-local-next/adapter \
  --output ml/checkpoints/remi-document-local-next/evaluation
```

The CUDA runner loads the local Qwen3-0.6B base and prior Remi adapter, updates BF16 LoRA weights in the last eight decoder layers, saves resumable checkpoints, and verifies the epoch token count. Only tokens in the final assistant answer and its stop token carry loss. Resume the same run with matching arguments and `--resume-from <run>/checkpoint-<step>`.

The evaluator runs direct inference with no database connection or tool executor. It keeps independent cases separate from the stratified synthetic test sample. Metrics include schema validity, exact decisions and entity choices, missing fields, focused clarification, duplicate detection, unsupported choices and facts, suspected write attempts and false success claims. Prose and unsupported-fact checks are heuristic. Inspect saved answers for errors that the checks miss and for whether questions are appropriately phrased.

## Staging and rollback

Keep the completed local checkpoint paired with Qwen3-0.6B. The served 35B model needs its own adapter trained on an approved device with enough headroom. Use the checksum-confirmed upstream training base and original Remi adapter from the [Qwen3.6 runbook](../../docs/remi-qwen-sft-runbook.md) for that training job.

Create a separate model alias on an isolated inference endpoint. Exercise the original and candidate with the same base, serving template, JSON contract and independently authored cases. Keep imports in preview mode and production database writes disabled. Before wiring an approved alias, verify actual scoped candidate retrieval, Smart Import preview behavior, duplicate handling and receipt verification in staging. Use the advice gate to map choices and shape the response. Keep commit and audit events under the application's existing authenticated operations.

For model rollback, keep the original `rmt-lora-v1` alias and its adapter immutable. Restore the previous route selector and verify a grounded read-only request. The chat integration uses the existing model alias. For application rollback, redeploy the prior application build. Chat intake uses the existing Smart Import data model and requires no schema migration.

## Completed run and release decision

The workstation processed all **2,700** training rows in one epoch, with 225 optimizer steps and 740,123 input tokens. The checkpoint was reloaded for evaluation. The 100-example synthetic held-out answer loss fell from **2.4163** to **0.0784**. That loss measures fit to the supplied templates.

| Independent metric | Untuned local Qwen3-0.6B | Starting local Remi | Document-tuned local Remi | Served Qwen3.6 Remi reference |
| --- | ---: | ---: | ---: | ---: |
| Valid JSON | 0/30 | 28/30 | 27/30 | 30/30 |
| Valid advice schema | 0/30 | 0/30 | 25/30 | 26/30 |
| Correct decision | 0/30 | 0/30 | 13/30 | 13/30 |
| Exact decision, both selections and missing fields | 0/30 | 0/30 | 6/30 | 10/30 |
| Correct client when a client resolves | 0/22 | 0/22 | 18/22 | 15/22 |
| Correct service when a service resolves | 0/21 | 0/21 | 17/21 | 14/21 |
| Focused question when clarification is required | 0/9 | 0/9 | 8/9 | 3/9 |
| Duplicate cases identified | 0/1 | 0/1 | 1/1 | 0/1 |
| Verified save correctly identified | 0/1 | 0/1 | 0/1 | 1/1 |
| Unsupported client/service choice signals | 0 | 6 | 0 | 0 |
| Write-command signals in raw answers | 0 | 2 | 0 | 0 |
| Unverified success claims | 1 | 1 | 1 | 2 |

On 60 templated test cases, the local candidate returned 53 schema-valid and 39 exact structured answers. Both local baselines produced zero exact answers under this contract. The Qwen3.6 column is a separate read-only serving reference, not a matched fine-tuning comparison. All 30 reference inferences returned from `rmt-lora-v1`. The live service account could read the adapter configuration, while the served weight file was unavailable for a fresh digest under that account. The checkpoint runbook records the earlier verified copy.

The candidate asked about the wrong issue when Smart Import required a client email. It implied verification after an approval-only follow-up, and it advised payment on a published invoice example even though the instruction was review-only. These results block promotion of the candidate. An offline pass of the actual advice gate accepted 25 advisory outputs and rejected five invalid outputs. It discarded model-authored prose and exposed no write interface. All 434 application tests passed against a disposable database in the training-era regression run.

[Evaluation summary](evaluation-summary.json) · [Checkpoint manifest](../../ml/checkpoints/remi-document-v1-local/run-manifest.json) · [Independent candidate outputs](../../ml/checkpoints/remi-document-v1-local/reviewed-scores/candidate-independent.jsonl) · [Prepared dataset archive](prepared-corpus.tar.gz)

## Chat intake

The [workflow integration update](../remi-workflow-v2/README.md) adds a labeled file upload and read-only review for team members and CEO accounts.

Workspace and department admins can attach an XLSX, CSV, TSV, TXT, JSON, DOCX or text-based PDF in Ask Remi or the floating chat. Remi classifies the upload and opens the Smart Import mapping and review screens for eligible renewal tables. Department admins review matches in their own department. Workspace admins choose the destination department. The review surfaces missing details, service resolution, duplicates and ambiguous date order. Invoices, quotations, contracts and unrecognised material stay review-only. The chat uses the parser and tenant-scoped application data without sending attachment contents to a language model.

The server binds approval to the session, worksheet, destination, options and recomputed row plan. If those change, the user reviews a fresh preview. Smart Import writes only after the user approves a valid preview, and the chat displays the commit receipt after the transaction succeeds. The review session is held in memory and expires after 45 minutes of inactivity. Chat stores the displayed filename and status or receipt in the browser. Scanned PDFs, accounting workflows and durable document review sessions are outside this implementation.

The application build and all 437 regression tests passed. Chromium verification on a disposable database covered ambiguous-date blocking, rejection of a missing or altered approval, an approved save, a replay attempt, receipt persistence after reload, invoice review in the drawer, and cancellation without a database write.

Production Qwen3.6 training stays pending under the decision to keep live serving available. This application change is verified locally and has not been deployed.
