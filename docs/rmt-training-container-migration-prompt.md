# RMT Agent — Stop Spawning a Separate Trainer Container, Migrate Into the Existing Qwen Container (Build Prompt for Kilo Code / Antigravity)

**Paste this whole file into Kilo Code/Antigravity on the DGX box.** It corrects a mistake from the last run, not the training plan itself — `claude/rmt-agent-training-qwen-cpu-datasets.md` is still the dataset/training spec; this doc only fixes *where the training runs and where the result ends up.*

---

## 0. What went wrong

`docker ps -a` on the DGX shows:

```
7358a7b53989  dgx-spark-trainer:latest   "python3 train_remi_..."   Exited (0) 14 hours ago   remi-qwen-cpu-trainer
d81b19ecd163  vllm/vllm-openai:v0.27.4   "vllm serve nvidia/Q..."    Up 2 hours (healthy)       ai-qwen3.6
```

`ai-qwen3.6` is the real, already-running vLLM container serving the Qwen model RMT talks to. `remi-qwen-cpu-trainer` is a **separate container that was created just to run the training script** — that is the mistake. The instruction was to train *the Qwen model that `ai-qwen3.6` already serves* so it acts like Remi, not to stand up a second, independent container with its own copy of the model and its own lifecycle.

**Do not create a dedicated long-lived training container again.** Training is a one-off job, not a service.

---

## 1. Fix the architecture (what to actually do)

1. **Confirm what `remi-qwen-cpu-trainer` actually did before touching anything.** It exited cleanly (`Exited (0)`) 14 hours ago — check its logs (`docker logs remi-qwen-cpu-trainer`) and check whether it already produced a LoRA adapter / checkpoint on disk somewhere (bind mount or volume — find it with `docker inspect remi-qwen-cpu-trainer` under `Mounts`). If a usable adapter already exists from that run, you don't need to retrain from scratch — you need to **load it into `ai-qwen3.6`**, which is step 3 below.
2. **Identify the exact weights `ai-qwen3.6` is serving.** Get the model path/tag from its `vllm serve nvidia/Q...` command (`docker inspect ai-qwen3.6` or `docker logs ai-qwen3.6` for the full launch command). The CPU LoRA training (per `rmt-agent-training-qwen-cpu-datasets.md` §4) must point at **this exact model** — same weights, same tag — not a separately downloaded copy. No new model gets pulled.
3. **Run training as a one-off job, not a standing container**, using one of these two acceptable patterns:
   - **Preferred: `docker run --rm`** — run the training script in a disposable container (same image is fine) that mounts the dataset dir and an output dir for the adapter, runs to completion, writes the adapter to the mounted output path, and is removed automatically (`--rm`) the moment it finishes. Nothing persists as a running container afterward.
   - **Alternative: run it as a plain host process** (not in Docker at all) if the training libraries are already available on the DGX host Python — same rule applies, it just exits and leaves files behind, no container to clean up.
4. **Load the trained result into the existing `ai-qwen3.6` container — don't spin up a new serving container either.** vLLM supports LoRA adapters at serve time:
   - If `ai-qwen3.6` was launched with `--enable-lora`, you can hot-add the adapter via vLLM's LoRA API without restarting the container.
   - If not, restart `ai-qwen3.6` with `--enable-lora --lora-modules remi=<path-to-adapter>` pointed at the new adapter directory, so it serves the same base model it always did, now with the Remi LoRA available — same container name, same ports, same healthcheck.
   - Either way, **Remi runs as an adapter on the model `ai-qwen3.6` already serves**, not as a second always-on model or a second container.
5. **Remove the standalone trainer container once its output is safely copied out.**
   ```
   docker rm remi-qwen-cpu-trainer
   ```
   Only after step 1 confirms you've pulled out anything useful (logs, adapter, checkpoints) — don't delete it blind.
6. **Verify end state:** `docker ps -a` should show `ai-qwen3.6` (and your other existing containers) unchanged in count, no `remi-qwen-cpu-trainer`, and no new permanent container added. RMT's chat, hitting the same endpoint as before, now gets Remi's trained/fine-tuned behavior from that one container.

---

## 2. Going forward

- **Every future training run uses `docker run --rm` (or a plain host process)** — never `docker run -d` / a named long-lived container — for the training step itself. The only long-lived container in this picture is the serving container (`ai-qwen3.6`), which training feeds into, never duplicates.
- **Retraining (per the monthly cadence in the training docs) follows the same pattern:** disposable training job → new adapter version → hot-swap or restart-with-new-adapter on `ai-qwen3.6` → old adapter kept on disk for instant rollback → no extra containers accumulate over time.
- If at any point the plan seems to require a second serving container (e.g. to A/B test an adapter before promoting it), say so explicitly and get confirmation first — don't create it silently the way this one was.

## 3. Before you start
Reply with: (1) what `remi-qwen-cpu-trainer`'s logs and mounts actually show — did it finish producing a usable adapter, or does training need to be rerun; (2) the exact model path/tag `ai-qwen3.6` is serving; (3) whether `ai-qwen3.6` was started with `--enable-lora` already or needs a restart to add it; (4) confirmation that `remi-qwen-cpu-trainer` has been removed after its output was copied out, with the resulting `docker ps -a` pasted back.
