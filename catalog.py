"""Selected protocol passages, theorem statements and implementation boundaries."""

VM = "leanEthereum/leanVM"


def vm_spec(commit):
    isa = "doc/leanvm/body/02-vm-specification.tex"
    formal = "formal/Spec/LeanIsa.lean"
    pairs = [
        ("Public input", isa, "The public input fixes the first two memory words", formal,
         "LeanVM.Semantics.HoldsPublicInput", "The memory has 2^κ words, with 1 ≤ κ ≤ 30. The machine reads the first two words at field addresses g⁰ and g¹. Each word holds two input lanes and a zero third limb."),
        ("Write-once memory", isa, "Instructions never modify the memory witness", formal,
         "LeanVM.Semantics.Execution", "Execution records the memory size, one fixed memory image and a step count. The instruction function executeWith reads that image and returns registers, not a new image."),
        ("Execution", isa, "The Virtual Machine's execution loop is the following", formal,
         "LeanVM.Semantics.run", "The function run takes exactly the requested number of steps. It fails if the machine reaches the final registers too early. ValidExecution separately requires that the run starts at (1, 1) and ends at the final registers."),
        ("Bytecode", "doc/leanvm/body/08-end-to-end-protocol.tex", "lay instruction", formal,
         "LeanVM.Arithmetization.instructionSlots", "Each instruction occupies sixteen slots. Slots 0 to 2 are zero. Slot 3 holds the opcode as a power of g. The remaining slots hold operands, immediate values or flags. Unused slots are zero."),
        ("Aggregation", "doc/leanvm/body/10-ethereum.tex", "A node may publish any subset", "formal/Security/GuestSoundness.lean",
         "LeanVM.Node.SignatureClaimsHeld", "Every raw signature must verify. Each occurrence of a published claim needs a separate raw signature or child entry. Lean permits omissions and repeats within that limit. ChildrenProven checks child proofs separately."),
    ]
    return {"repo": VM, "commit": commit, "sections": [
        dict(title=title, path=path, match=match, formal=path_lean, decl=decl, summary=summary)
        for title, path, match, path_lean, decl, summary in pairs]}


def endpoints(specs, load):
    """Keep the protocol statements separate from implementation-specific evidence."""
    def security(file, decl, gloss):
        return dict(repo=VM, commit=specs["vm"]["commit"], path=f"formal/Security/{file}.lean",
                    decl=decl, gloss=gloss)

    pages = {}
    for name in specs:
        pages[name] = {role: load(f"pipelines/{name}-{role}.json")
                       for role in ("prover", "guest" if name == "vm" else "contract")}
        if name == "vm":
            statements = [
                security("LeanVmSoundness", "LeanVM.KnowledgeSoundness",
                         "With at most Q queries to the random permutation and its inverse, acceptance without successful extraction has probability at most (Q + 2^14)/2^128 + (Q + 2^14)²/2^255. The compiled extractor must recover a valid execution, not necessarily the one the prover used."),
                security("LeanVmCompleteness", "LeanVM.Completeness",
                         "The adversary chooses a program, input, execution and rate after at most Q queries. A valid choice requires a valid execution of committed size at most 2^30 and a rate exponent from 1 to 4. The probability of a valid choice and failure is at most (Q + 2^52)/2^320 + (Q + 2^82)²/2^508 in the random-permutation model. Failure means no proof or rejection. This covers the Lean prover with 2^25 nonce attempts, not the Rust prover."),
            ]
        else:
            statements = [s for s in pages[name]["prover"]["statements"] if s["decl"].endswith(".correctness")]
            if len(statements) != 1:
                raise ValueError(f"{name}: expected one signer correctness theorem")
        pages[name]["protocol"] = {"statements": statements}
    return pages
