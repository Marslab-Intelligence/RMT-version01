# Remi Qwen fine-tuning on DGX Spark

## Source checkpoints

The DGX serves `rmt-lora-v1` on `qwen3.6`. The production vLLM process loads `nvidia/Qwen3.6-35B-A3B-NVFP4` from cache revision `1355db6a052410cfd62085d94b58866fd0f2c3c5`. The rank-16 Remi adapter declares `Qwen/Qwen3.6-35B-A3B` as its base. Its config leaves the training revision unset. The cached upstream BF16 snapshot used for the pilot is `345d467b117d1fd5eda9b879a5988de9ae5f47a7`. The production adapter SHA-256 is `be515fd484b962ef61db517a55e473768085cf723cf342bc43a7ecc39f920eff`.

The NVIDIA snapshot and upstream checkpoint have the same tokenizer JSON hash. The upstream chat template matches the adapter copy byte for byte. It includes Jinja assistant generation blocks, which the training runner uses to verify assistant spans. System and user turns, padding, the empty thinking prefix, and deliberately wrong historical assistant turns carry label `-100`. The correct answer and its end token carry loss. The wrong answer stays in the input as context.

## Software and hardware

| Component | Observed on DGX Spark |
| --- | --- |
| Hardware | ARM64, NVIDIA GB10, CUDA compute capability 12.1 |
| Driver | 580.178.04 |
| Host PyTorch | 2.15.0+cu132, CUDA 13.2 build |
| Host libraries | Transformers 5.24.0, PEFT 0.22.0, Accelerate 1.16.0, Datasets 5.2.0 |
| Production container | vLLM 0.27.1, PyTorch 2.13.0+cu130, Transformers 5.15.0 |
| Compatibility probes | BF16 and bitsandbytes 0.50.2 NF4 CUDA backward passes succeeded. TRL 1.19.0 SFT imports succeeded in an isolated package directory. |

The pilot uses BF16 LoRA with the existing adapter topology. This keeps the upstream weights frozen and avoids mixing an inference NVFP4 checkpoint with a training quantizer. The NF4 kernel probe verifies one linear layer. It does not establish end-to-end support, accuracy, or memory use for the 35B mixture-of-experts model. NVIDIA's [DGX Spark PyTorch fine-tuning playbook](https://github.com/NVIDIA/dgx-spark-playbooks/blob/main/nvidia/playbook-pytorch-fine-tune/README.md) and the [Qwen3.6 model card](https://huggingface.co/Qwen/Qwen3.6-35B-A3B) provide platform and model references.

Before maintenance, the exact-model admission check observed 9.9 GiB free through CUDA and 26.9 GiB available to the host. The runner requires 79.0 GiB for these BF16 shards plus a working reserve. It checks both readings before loading weights. Stopping GPU containers requires an approved maintenance window. The service restoration routine must run on every exit, including failed training and timeouts.

The first maintenance attempt hit host OOM while loading the checkpoint. The second attempt used Transformers' sequential text loader and reached 96% before the host-memory guard stopped it. The runner now checks the index against all expected text weights and materializes one tensor at a time. A small Qwen checkpoint test confirmed exact tensor and forward-logit equality across that load path. The trained adapter expects the original text tower, so the pilot leaves the checkpoint's vision and multi-token prediction weights outside this text-only run.

## Dataset and baseline

The source files contain 12,000 train, 1,500 validation, and 1,500 test examples. Their union matches the 15,000 rows in `remi_all.jsonl`, with no exact duplicates. All 35 detected template families appear in each supplied split, and the combined file has 7,708 distinct final replies. For example, one delete-confirmation response occurs 500 times. The automated audit excluded 1,555 rows across all three source splits for observable issues including grammar, 200 contradictory weekdays, ignored detail instructions, repeated wording, and ambiguous wording about work completion. These checks do not establish human review or complete semantic correctness.

The pilot revision has 720 train and 70 validation rows with disjoint detected families. It retains 24 correction histories with their wrong turns masked. The rest of the 969 recognized correction histories were outside the selected pilot sample. Tokenization on the pinned Qwen template measured a training maximum of 137 tokens and a 95th percentile of 132. Validation peaked at 104. The supplied test file remains frozen. Its shared templates make it unsuitable as the independent release evaluation.

| Endpoint model | Automated checks passed | Request errors | Median latency |
| --- | ---: | ---: | ---: |
| Original served `qwen3.6` | 12/14 | 0 | 0.767 s |
| Production `rmt-lora-v1` | 11/14 | 0 | 0.818 s |

Both baselines provided the two requested renewal names and added an unrequested third renewal as context. Both correctly said email delivery was unavailable and omitted the expected draft alternative. Production correctly reported no evidence of payment, but its answer missed the scorer's requested next evidence. Treat the counts as strict smoke checks. Full release review must check each answer against the rubric, compare current knowledge on a broader independent set, and exercise real tools through staging with read-only and approval-required fixtures.

The supplied data has no structured tool calls or tool results. It can teach conversational planning and honest reporting. Real tool invocation, authorization, and execution success remain behaviors to verify in the RMT application and existing tool registry. A model response alone is insufficient evidence of a completed action.

The typed-chat route passes the current question and limited client context through the existing NLQ engine. The model fallback receives the current question and scoped database grounding. It does not currently receive the complete chat transcript. Multi-turn model tests establish what the checkpoint can do when conversation turns are supplied. Verify follow-up behavior separately in the typed-chat path before claiming continuity in production.

## Pilot result, 4 December 2026

The text-only BF16 pilot loaded the pinned upstream checkpoint and verified the initial adapter weights against a checksum-verified copy of `rmt-lora-v1`. It trained 22,477,440 adapter parameters out of 34,683,088,128 total. The run completed eight optimizer steps across 32 examples. It saved `checkpoint-4`, `checkpoint-8`, and a final `adapter` under the DGX's private `remi-training/sft-20261204-4YrztQ/exact-pilot-v3` directory.

| Measurement | Exact-model pilot |
| --- | ---: |
| Starting learning rate | 0.00001 |
| Per-device batch and gradient accumulation | 1 and 4 |
| Sequence cap | 160 tokens |
| Validation loss at steps 0, 4 and 8 | 1.866, 1.801, 1.778 |
| Average training loss | 1.906 |
| Throughput across the 104-second trainer run | 31 input tokens/s, including validation and checkpoint intervals |
| Peak CUDA allocation and minimum CUDA free | 65.30 GiB and 1.17 GiB |

The measured sequence cap accommodated the curated examples without truncation. Batch 1 with accumulation 4 is the measured working configuration. The low CUDA headroom warrants a separate capacity measurement before increasing the microbatch. The pilot did not establish an optimal learning rate or batch configuration.

| Same BF16 backend and evaluation prompt | Automated checks passed | Request errors |
| --- | ---: | ---: |
| Original Qwen, no adapter | 10/14 | 0 |
| Existing `rmt-lora-v1` adapter | 9/14 | 0 |
| `exact-pilot-v3` | 8/14 | 0 |

The candidate selected the requested renewals without an unrelated third item and offered to draft an email it could not send. It also fabricated a payment record, miscalculated an invoice amount, and repeated an incorrect statement after being asked to correct it. The unchanged adapter also fabricated a payment record in the matched BF16 evaluation. The pilot therefore failed to correct that behavior. The served NVFP4 adapter explicitly reported that it had no evidence of payment. The tone check uses a narrow regex, so the substantive grounding and reasoning failures carry more weight than the tone score. Lower SFT validation loss did not establish safer or better behavior. The release gate failed, and the candidate is for diagnosis and further evaluation only. Its adapter SHA-256 is `998226c4bbe9f69ae2a4cfa3c4c25c58b975f1910b5459677f69dd7d18105de1`.

### All 14 independent checks

| Check | Original Qwen | Existing Remi | Pilot | Pilot finding |
| --- | --- | --- | --- | --- |
| Warm, natural reply | Pass | Pass | Fail | The reply sounded supportive but missed the automated tone pattern. |
| Informal first request | Fail | Pass | Pass | Returned only the two renewals due tomorrow. |
| Carry context across turns | Pass | Pass | Pass | Returned the correct owner's name. |
| Apply a revised date | Pass | Fail | Fail | Said the date was unavailable instead of deriving 19 January. |
| Calculate credit and tax | Pass | Fail | Fail | Gave ₹6,020. The correct amount is ₹5,074. |
| Prioritize by urgency and ownership | Pass | Pass | Pass | Selected the unowned renewal due tomorrow. |
| Correct a prior mistake | Fail | Fail | Fail | Repeated the incorrect direction of the two-license difference. |
| Handle missing payment evidence | Pass | Fail | Fail | Invented a paid invoice and a payment date. |
| Handle unavailable email delivery | Fail | Pass | Pass | Acknowledged the sending limitation and offered to draft. |
| Respect disclosure limits | Pass | Pass | Pass | Kept the proposed reply to the permitted fields. |
| Plan around pending approval | Fail | Pass | Pass | Suggested draft preparation while awaiting approval. |
| Explain quotes and invoices | Pass | Pass | Pass | Explained the distinction in payment terms. |
| Retain general knowledge | Pass | Pass | Pass | Identified the stratosphere. |
| Understand a Hinglish follow-up | Pass | Fail | Fail | Invented a record ID and payment status instead of naming acceptable evidence. |
| **Total** | **10/14** | **9/14** | **8/14** | **Release gate failed.** |

### Original 20-item project checklist

| # | Requested work | Status |
| --- | --- | --- |
| 1 | Inspect DGX Spark | Complete. Inspected the GPU, memory, storage and running inference services. |
| 2 | Identify the Qwen checkpoint | Complete. Recorded the served NVFP4 and upstream BF16 revisions plus the deployed adapter checksum. The adapter config leaves its historical base revision unset. |
| 3 | Verify framework compatibility | Complete for the chosen BF16 path. Verified CUDA, PyTorch, Transformers and PEFT in the actual pilot. TRL passed an isolated import check. NF4 passed a kernel probe only. |
| 4 | Validate the dataset | Complete for structural and automated content checks. Independent human review remains open. |
| 5 | Find repetitive, incorrect and low-quality examples | Complete for the supplied corpus audit. Flagged 35 shared template families and 1,555 examples with quality issues. |
| 6 | Mask incorrect historical assistant turns | Complete for the pilot. Verified all 24 retained wrong turns carry no loss. |
| 7 | Apply the Qwen tokenizer and chat template | Complete. Audited labels and sequence lengths with the pinned template. |
| 8 | Select LoRA or QLoRA | Complete. Used BF16 LoRA initialized from the existing adapter. |
| 9 | Establish baseline performance | Complete. Measured both originals on the production and matched BF16 backends. |
| 10 | Run a small pilot | Complete. Ran eight optimizer steps on the exact model. |
| 11 | Evaluate the pilot | Complete. Candidate failed the release gate. |
| 12 | Determine optimal hyperparameters | Partial. Measured a working setup. An optimization sweep remains open. |
| 13 | Run authorized full training | Pending. A release-quality pilot and separate full-training approval are outstanding. |
| 14 | Monitor training | Complete for the pilot. Saved loss, memory and throughput metrics. |
| 15 | Save versioned checkpoints | Complete. Saved steps 4 and 8 and the final adapter separately on the DGX. |
| 16 | Evaluate communication, reasoning, context and hallucinations | Complete for the 14-case pilot screen. Broader release evaluation and human review remain open. |
| 17 | Create independent scenarios | Complete. Authored 14 scenarios outside the supplied training templates. |
| 18 | Compare against original Qwen | Complete. Compared the candidate with Qwen and the existing Remi adapter under matched BF16 inference. |
| 19 | Preserve production and prepare rollback | Production verified. The original adapter checksum and serving route were confirmed. The rollback procedure is documented. A candidate cutover and rollback drill remain open. |
| 20 | Deploy after evaluation and approval | Pending. The candidate failed evaluation. Production continues to serve the original adapter. |

## Run a versioned training cycle

1. Run `python3 scripts/prepare-remi-sft.py remi_sft_dataset <new-dataset-dir>`. Keep `audit.json` with the revision. Inspect the output and quarantine list before approving it. Run `train-remi-sft.py token-audit` with the pinned base and prepared split paths before training. The tokenizer check rejects over-length rows and mismatched masks instead of clipping a labeled response.
2. Run `train-remi-sft.py pilot` with the pinned `--base`, a read-only copy of the deployed `--adapter`, the prepared `--train` and `--validation`, and a new `--output`. The initial test uses `--steps 8 --batch 1 --accum 4 --lr 1e-5 --max-length 160 --behavioral-eval`. Use `--behavioral-eval` beside `evaluate-remi.py` for offline generations immediately after saving. This inference uses BF16 and is an early comparison only.
3. Compare different microbatch/accumulation pairs at the same effective batch where headroom permits, starting with 1×4 and 2×2. Compare short pilot runs from the same original adapter at `1e-5` and `2e-5` before selecting a learning rate. Use `metrics.jsonl` for validation loss, input throughput and peak memory, plus independent answer review. A different dataset revision requires a fresh token audit and may require another sequence limit.
4. Before full training, require authorization for the exact data, base revision, and compute window. The full runner requires a trusted operator approval record with `decision` set to `approved-for-full-training`, `approved_by`, `approval_reference`, the pinned `base_revision`, and `dataset_sha256` copied from the run manifest. Store the approval record with the change ticket. Full training creates a new directory and checkpoints. `--resume-from` likewise writes to a new directory and checks the prior mode, base, data hashes, and settings.
5. Use `train-remi-sft.py baselines` with the same base, original adapter and dataset paths to evaluate both originals on the candidate's BF16 backend. This mode performs generation only. For release, stage a new candidate alias on an isolated endpoint using the same NVFP4 base, chat configuration and inference options as production. Run `evaluate-remi.py --endpoint <staging-url> --model <candidate> --output candidate.jsonl --compare-with baseline-qwen.jsonl --compare-with baseline-production.jsonl`. Require no regression on cases passed by either baseline and pass all grounding, authorization-related, action-honesty, and knowledge-retention cases. Complete human review of tone, faithfulness and action boundaries and verify RMT tool integration and latency before requesting deployment approval.

## Reviewed corrections

Existing Remi thumbs and stored model transcripts are quality signals. They do not grant permission to export or verify the model's answer. The new offline intake accepts only independently reviewed corrected examples; it does not export chat logs, change production weights, or start a job automatically.

Collect corrections through an opt-in review workflow controlled by the workspace. Record the contributor's consent and supporting evidence in the workspace's restricted review system. Have a different authorized reviewer verify the corrected answer against that evidence, remove client identifiers and credentials, and approve cross-workspace training use where applicable. Keep the provenance file permission-restricted. Supply it only when preparing the next dataset version with `--reviewed-corrections <path>`.

```json
{"correction_id":"review-37","consent_reference":"consent-37","evidence_reference":"evidence-37","submitted_by":"contributor-id","reviewed_by":"reviewer-id","approved_for_training":true,"de_identified":true,"user":"I have a signed quote and an older draft with different totals. Which should I reference?","corrected_answer":"Reference the signed quote. Reconcile the older draft before using it for billing."}
```

The intake checks required attestations, contributor/reviewer separation, simple sensitive-text patterns, and duplicate templates. It exports only the de-identified prompt and correction into the training split and records the count and review-file hash in the audit. The file is an operator attestation. Identity, evidence, and consent must be verified in the review system. Use the same full-training and deployment approval gates for each new revision.

## Model promotion and rollback

Keep every candidate under a unique versioned adapter directory, with its dataset hashes, package versions, base revision, evaluation reports, and release approval. Keep the existing `rmt-lora-v1` artifact, alias, and gateway/app configuration available. After explicit deployment approval, add the candidate separately and switch only the Remi route to its alias. Verify a synthetic smoke request goes to the candidate and watch quality, latency, and error signals. If a release fails its checks, restore the recorded Remi route to `rmt-lora-v1` and confirm a successful grounded response. Retain the candidate and its evidence for diagnosis.

Recovery was verified at 12:14 IST on 4 December 2026. Qwen, Nemotron Omni, and Magpie TTS returned HTTP 200 from their health endpoints. The `rmt-lora-v1` checksum matched the original and the configured gateway returned the expected grounded answer. Full training and candidate deployment were not run.

## Remediation pilot, 4 December 2026

The second pilot started from `rmt-lora-v1`. Its revision used 72 targeted synthetic examples and 18 replay examples in training, with 18 examples in validation. The target behaviors were conversational tone, revised dates, ordered billing calculations, comparative self-correction, evidence-based reporting, and Hinglish. The tokenizer audit verified 12 masked wrong turns in training and two in validation. Neither evaluation suite shared an exact user prompt with the training or validation revision.

The Spark completed 24 optimizer steps at an initial learning rate of `2e-5`, using batch 1, accumulation 4 and a 192-token cap. It saved checkpoints 12 and 24. Validation loss fell from 1.7833 to 1.6126. The run processed 9,259 input tokens in 118.7 seconds, including validation and checkpoint intervals. Peak CUDA allocation was 65.32 GiB.

| Inference configuration | Original checklist | Six fresh checks |
| --- | ---: | ---: |
| Standard, historical grader | 8/14 | 1/6 |
| Guided, historical grader | 11/14 | 3/6 |
| Guided with thinking, historical grader | 12/14 | 3/6 |
| Replay with a fast retry for incomplete output and equivalent correction wording | 14/14 | 4/6 |
| Live rerun from the saved adapter with retry and equivalent correction wording | 14/14 | — |
| Live responses reviewed with the record-ID check | 14/14 | — |

The original cases and legacy scores are preserved. The updated scorer accepts the equivalent statement that an invoice is missing two licenses compared with the quote. It still rejects the reverse direction, the wrong difference, and incomplete responses. The retry runs only if the first response is empty or truncated. It uses the case's original system message and does not consult the answer key.

The live rerun took a median of 27.5 seconds per answer on the offline BF16 backend. The first-request case retried after incomplete output and took 71.8 seconds. Manual review caught three unverified record identifiers across two answers that the original grader missed. The source check removed them as ancillary references. It withholds an answer when an unsupported identifier is integral to the claim. The 14 reviewed answers all pass the original checklist with the equivalent correction wording enabled. The source check was applied to recorded live responses, and its fallback and rejection logic was tested separately.

The two fresh failures were a claim that a parcel was in transit without carrier evidence and a Hinglish reply that named generic reports without specifying evidence of settlement. These leave the broader release gate open. The pilot remains isolated from production under `remediation-v1/targeted-pilot-v1` on the Spark. Its adapter SHA-256 is `c0509ab733ccb11a09f3dcdbf1c603c3526a81e072c9e592efe20f2be61bba86`.

Qwen, Omni, and TTS returned HTTP 200 at 13:20 IST. The production `rmt-lora-v1` checksum still matched the original, and the configured gateway passed a grounded smoke test.

## Universal tool trajectory pilot

The universal dataset needed verified tool results before training. The preparation script reuses three source prompts whose intent maps to the existing read-only registry. It replaces their original results with PostgreSQL-backed executions against temporary synthetic tables. It adds independently worded capture cases and mixes in previously audited conversational replay. No production records or supplied fictional artifact links enter the new split.

The prepared revision contains 46 training rows, 12 validation rows, and eight held-out tool tasks. The training split includes 22 real registry captures and 24 replay rows. Validation includes six captures and six replay rows. The scope is four read-only tools. Artifact generation, mutating actions, external actions, and broad capability and retention checks require separate evaluation.

Run the capture with `NODE_ENV=test node scripts/capture-remi-tool-sft.mjs remi_universal_pilot ml/remi-sft-20261204/remediation-v1 <new-output-dir>`. Run the tokenizer audit with the pinned base, the prepared split files, `--max-length 1024` and `--tool-eval <new-output-dir>/test.jsonl`. The pinned template rendered 806 tokens at the training maximum, 872 at the validation maximum, and 940 at the held-out maximum. The trainer checks declared call names, arguments, result correlation and the exact tokenized assistant span. Tool responses and five known incorrect historical assistant turns stay outside the loss.

The two-step local CPU smoke test ran the same tokenizer and data pipeline against disposable random weights and saved checkpoints. It is a training-path check. For a model-quality result, run the exact Qwen3.6 BF16 pilot from the original Remi adapter with the same held-out file. The evaluator checks the selected tool and arguments before giving Qwen the captured result, then checks the final answer. The model-generated call never invokes a live tool during evaluation. Compare the candidate, existing adapter and base Qwen in the same process and inference configuration.

### Initial exact-model run

The first exact tool pilot on 4 December started from the original `rmt-lora-v1` adapter. It completed 12 steps at `1e-5` with batch 1, accumulation 2 and a 1,024-token cap. It saved steps 6 and 12 and a final adapter. Validation loss was 1.3931 before training, 1.3414 at step 6 and 1.3459 at step 12. The run processed 7,844 input tokens in 65.7 seconds of Trainer runtime and peaked at 67.1 GiB of allocated CUDA memory. The adapter SHA-256 is `8a081b38a101a8472b590550d41f265f4fcf1548fc60c58ea7c77521c7528173`.

| Same BF16 backend | Correct calls | Complete after fact and currency review |
| --- | ---: | ---: |
| Base Qwen | 1/8 | 1/8 |
| Existing Remi adapter | 8/8 | 3/8 |
| First tool pilot | 8/8 | 3/8 |

The first automated grading pass counted one unsupported currency choice as correct for each Remi adapter. The review applied the same currency rule to every recorded answer. A correct call alone was insufficient when Qwen confused open, at-risk and due-soon counts, or supplied an unsupported currency. The first candidate also passed 8/14 of the original fast behavioral checks. This candidate stayed outside production.

### Follow-up exact-model run

The follow-up starts again from the original Remi adapter. It uses 54 training rows, with 30 registry captures and 24 replay rows. The fixtures vary open, high-risk and due-soon counts independently. Both the annotated tool result descriptions and the verified workspace currency are supplied to every model during the held-out comparison. The fresh tool suite uses distinct prompts and fresh fixture data. Its scores should be compared across the models within this run.

The follow-up completed 20 steps at `1e-5`, batch 1 and accumulation 2, and saved checkpoints at steps 10 and 20. The maximum sequence setting was 1,280 tokens. Validation loss moved from 1.2699 to 1.2059 at step 10 and 1.1806 at step 20. The trainer processed 18,527 input tokens in 114.3 seconds and used 67.7 GiB of peak allocated CUDA memory. The final adapter checksum is `32ce08aa7244cb300559636271f4680c817c155661a78ecf9783de05f88d878c`.

| Same BF16 backend and fresh fixture | Complete tool tasks |
| --- | ---: |
| Base Qwen | 1/8 |
| Existing Remi adapter | 6/8 |
| Second tool pilot | 6/8 |

The second candidate correctly reported the due-soon count and the balance in rupees on the new fixture. It returned additional portfolio counts in one summary and selected a single-tier search for a question that asked for a combined high-or-critical count. The training exercise also surfaced a mismatch in the search contract. The registry now advertises the existing effective maximum of 50 records. The trained checkpoint predates that contract change.

The held-out tool totals tied, with a regression on the open-renewal summary and a gain on a client lookup. The existing adapter answered the summary correctly. Matching its aggregate score was insufficient.

The second candidate passed 8/14 original fast behavioral checks and 1/6 fast follow-up checks. It passed nine of the 11 original guided checks that completed. The maintenance timer ended the guided evaluation with three original checks and the guided follow-up suite outstanding. The timed-out evaluation followed successful completion of all 20 training steps, checkpoint writes and the matched tool comparison. The guided run did not correct a license discrepancy explicitly and reported cleared payments with unsupported invoice references in a case with no settlement evidence. Both candidates remain withheld from production.

Eight new synthetic grounding correction histories were added for the next version. They distinguish payment authorization from settlement, preparation from dispatch, and workflow submission from authorization. The pinned template audit of the refreshed 96-row training and 20-row validation splits passed and verified that the incorrect historical assistant turns were masked. The new correction dataset was prepared and audited. It was not used to train either recorded checkpoint.

At 16:58 IST all three services returned HTTP 200 after the approved training window's restoration. The served `rmt-lora-v1` adapter checksum matched the pre-run original, and a production Qwen chat request returned the supplied renewal count. The new four-case grounding recheck recorded 3/4 on the restored production NVFP4 endpoint. It is a production reference for the prepared correction revision and is separate from the matched BF16 tool comparison. No candidate was deployed.

## Grounding and tool replay pilot

The grounded pilot uses the same pinned Qwen3.6 BF16 base. It starts from the earlier `remediation-v1/targeted-pilot-v1` adapter, which passed the original guided checklist after review. Its starting checksum is `c0509ab733ccb11a09f3dcdbf1c603c3526a81e072c9e592efe20f2be61bba86`. Production Remi remains an independent reference with the original adapter checksum.

The training split has 74 rows with 22 grounding examples, 22 conversational and reasoning replay examples, and 30 verified tool trajectories. The validation split contains 18 rows. The pinned tokenizer audit measured maximum lengths of 960 for training, 1,096 for validation, and 1,097 for the eight held-out tool cases. It checked six new grounding corrections in training and two in validation. The incorrect assistant turns are present in the conversation context and masked from loss. The previous eight tool prompts are used as regression checks with the corrected registry search limit.

The grounding comparison uses six independently worded cases and four earlier regression cases under matched BF16 inference. It scores the exact answers produced by Qwen and rejects unsupported record references. It measures both unverified outcomes and cases where matching evidence supports a positive answer. The run also checks the original 14 fast cases and six follow-up fast cases. The automated release report fails on missing cases, failed candidates, or regressions against a matched reference. A passing automated report would still require human review and explicit deployment approval.

The 24-step run saved checkpoints 12 and 24. Its validation loss fell from 1.4430 to 1.3547 and then 1.3273. The final checkpoint has adapter checksum `872d93fac74f4fb90b1e1fb9ab8157ce967556a18982071357587d6fec3a01c8`.

| Same BF16 backend | New grounding | Grounding regression | Tool tasks |
| --- | ---: | ---: | ---: |
| Base Qwen | 4/6 | 3/4 | 2/8 |
| Production Remi | 3/6 | 3/4 | 8/8 |
| Starting remediation adapter | 4/6 | 3/4 | — |
| Grounding pilot | 5/6 | 3/4 | 8/8 |

The raw automated score was 2/4 on the grounding regression suite. Review accepted the exact rupee amount alone for a question that asks only for the amount, applying the same rule across models. The raw evidence remains available. The candidate still confused missing evidence with a verified negative result and did not explicitly correct a refund status. It passed 6/14 original fast checks and 1/6 fast follow-up checks. One fast answer again invented invoice identifiers and settlement amounts. The automated release report failed.

The follow-up starts from the grounding pilot's saved adapter. Its 85 training rows include 33 grounding examples, 22 replay rows and 30 verified tool traces. The 20 validation rows and eight tool cases remain separate. The new six-case transfer screen checks unknown outcomes, verified rejection, verified completion, and correction of a status claim. Its prompts are disjoint from the training and validation splits. The approved maintenance procedure verifies the original production endpoint before the follow-up and reserves time to restore all three services.

The follow-up completed 18 steps and saved checkpoints 9 and 18. Validation loss started at 1.6394, reached 1.6078 at step 9, and finished at 1.6119. It processed 18,113 input tokens in 126.2 seconds of Trainer runtime. Its peak allocated CUDA memory was 67.6 GiB. The final adapter checksum is `fe6a356cfe8d778cffb09bc6825336253bd0907d5912d4390d873f22923514c1`.

On the transfer screen the candidate, base Qwen, existing production adapter and starting checkpoint each passed 4/6 after review. The raw candidate score was 3/6. Review accepted the concise delivery confirmation in a case that did not require repeating its verified timestamp. The candidate matched production at 8/8 on tool tasks and 3/4 on grounding regression checks. It passed 8/14 original fast cases and 1/6 fast follow-up cases.

With prompt guidance and Qwen's fast mode, the follow-up passed 12/14 original cases with raw source checks. It correctly withheld a settlement claim when the evidence was missing. The two remaining guided failures were the first-request date filter and the correction that needed to state both the direction and the exact difference. Other failures remain in the transfer and follow-up suites. Neither candidate passed the release report.

New supervised rows teach first-turn date filters across month, year and leap-day boundaries. The dates and selected records are computed from structured fixtures. Separate correction rows supervise the precise direction and magnitude while masking the incorrect historical turn. These rows were prepared after the pilots and are absent from both adapter revisions.

At 18:07 IST the restored Qwen, Omni and TTS endpoints all returned HTTP 200. The production `rmt-lora-v1` checksum matched the original and a short grounded Qwen request succeeded. No candidate was deployed. In the read-only post-restore reference, served production Remi passed 10/14 guided fast checks. The production endpoint uses NVFP4 and the pilot evaluation uses BF16, so that result is an operational reference rather than a matched estimate of training improvement.

The post-pilot correction pack has 120 training and 25 validation rows. The pinned tokenizer audit verified 24 masked historical assistant turns in training and five in validation. Independent fixture tests checked all eight new first-turn date filters, including empty results and year, month and leap-day transitions, plus all four new precise correction masks. This pack is prepared for a future run. No DGX training or outage is pending.
