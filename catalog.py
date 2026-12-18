"""Selected protocol passages, theorem statements and implementation boundaries."""

VM = "leanEthereum/leanVM"
CONTRACTS = {
    "sphincs": ("0fd3842d4c412f9cc650ada49f98d6d6982b9620", "LeanSphincsFv"),
    "xmss": ("d63f5274d8632d51519e46aacf826fbcbd3ba8b7", "LeanXmssFv"),
}


def vm_spec(commit):
    isa = "doc/leanvm/body/02-vm-specification.tex"
    formal = "formal/Spec/LeanIsa.lean"
    pairs = [
        ("Public input", isa, "The public input fixes the first two memory words", formal,
         "LeanVM.Semantics.HoldsPublicInput", "The public input fixes two memory words. Lean checks their values at addresses zero and one in the index space."),
        ("Write-once memory", isa, "Instructions never modify the memory witness", formal,
         "LeanVM.Semantics.Execution", "The execution contains one memory image. Instructions constrain this image instead of updating it."),
        ("Execution", isa, "The Virtual Machine's execution loop is the following", formal,
         "LeanVM.Semantics.run", "The machine stops at the final register pair. Lean rejects a trace that tries to take another step from there."),
        ("Bytecode", "doc/leanvm/body/08-end-to-end-protocol.tex", "lay instruction", formal,
         "LeanVM.Arithmetization.instructionSlots", "Each instruction occupies sixteen slots. The first three are zero. The opcode and operands occupy the remaining slots."),
        ("Aggregation", "doc/leanvm/body/10-ethereum.tex", "A node may publish any subset", "formal/Security/GuestSoundness.lean",
         "LeanVM.Node.SignatureClaimsHeld", "Every signature claim that a node publishes must come from a raw signature or a child. The node need not publish every claim."),
    ]
    return {"repo": VM, "commit": commit, "sections": [
        dict(title=title, path=path, match=match, formal=path_lean, decl=decl, summary=summary)
        for title, path, match, path_lean, decl, summary in pairs]}


def statement(pin, path, decl, gloss):
    return dict(repo=pin[0], commit=pin[1], path=path, decl=decl, gloss=gloss)


def step(pin, label, status, what, path):
    return dict(label=label, status=status, what=what, refs=[dict(repo=pin[0], commit=pin[1], path=path)])


def endpoints(specs, release):
    vm = (VM, release["commit"])
    limits = "formal/LIMITATIONS.md"
    end = "formal/Security/Theorems.lean"
    pages = {}
    for name, (rev, namespace) in CONTRACTS.items():
        scheme = specs[name]
        pin = (scheme["repo"], scheme["commit"])
        prefix = "leanSphincs" if name == "sphincs" else "leanXMSS"
        correct = statement(pin, "formal/Statements/Correctness.lean", prefix + ".correctness",
                            "The specified signer produces a signature that verifies, subject to the search failure bound. This is not a theorem about the Rust signer.")
        pages[name] = {
            "protocol": {"statements": [correct]},
            "prover": {
                "description": "For a signature scheme, the prover is the signer. The correctness theorem covers the Lean algorithm, not its compiled implementation.",
                "steps": [
                    step(pin, "Scheme", "proved", "The scheme specifies how to derive keys, sign a message and check a signature.", "formal/Scheme/Spec.lean"),
                    step(pin, "Signer correctness", "proved", correct["gloss"], correct["path"]),
                    step(vm, "Rust signer", "checked", "leanVM checks known answers. No equivalence proof connects the Rust signer to this Lean theorem.", f"crates/lean_{name}/src/scheme.rs"),
                    step(pin, "Caller", "trusted", "Never sign twice with the same leaf index." if name == "xmss" else "The caller must respect the signing limit of the selected profile.", "formal/Statements/Security.lean"),
                ], "statements": [correct],
            },
        }
        evm = (f"tcoratger/lean-{name}-fv", rev)
        main = namespace + "/Main.lean"
        pages[name]["contract"] = {
            "description": "This proof covers one EVM runtime. It does not identify a deployed address or certify other versions of the scheme's contract.",
            "steps": [
                step(evm, "Runtime bytecode", "proved", "The theorem starts at byte zero of CODE, not at the source file or the deployment transaction.", main),
                step(evm, "Call conditions", "trusted", "Check the fork, calldata size and available gas. The proof uses EthLib's single gas counter.", "README.md"),
                step(evm, "EVM verdict", "proved", "Under those hypotheses the runtime returns the specified verification result for a well-formed call. The theorem also specifies reverts and the final state.", main),
                step(evm, "Deployment", "trusted", "Compare the deployed runtime with the bytes in the theorem before relying on this result. This guide does not check a live chain.", "README.md"),
            ],
            "statements": [statement(evm, main, namespace + ".answers", "The EVM frame stops and answers according to the verifier specification under the stated call conditions.")],
        }

    def security(file, decl, text):
        return statement(vm, "formal/Security/" + file + ".lean", decl, text)

    sound = security("LeanVmSoundness", "LeanVM.KnowledgeSoundness", "Knowledge soundness bounds the probability that verification succeeds but extraction fails in the random-permutation model.")
    complete = security("LeanVmCompleteness", "LeanVM.Completeness", "Completeness bounds the probability of failure for an eligible execution and the honest Lean prover.")
    guest = security("GuestSoundness", "LeanVM.Node.GuestKnowledgeSoundness", "A valid guest execution decodes to a witness for one node.")
    pages["vm"] = {
        "protocol": {"statements": [sound, complete]},
        "prover": {
            "description": "The completeness result concerns the honest Lean prover. Soundness does not depend on an honest prover.",
            "steps": [
                step(vm, "Execution", "proved", "The completeness experiment requires an eligible program, public input, execution and rate.", complete["path"]),
                step(vm, "Lean prover", "proved", "The honest prover builds a witness and runs its proof script against the verifier.", "formal/Spec/Prover/Prove.lean"),
                step(vm, "Completeness", "proved", complete["gloss"], end),
                step(vm, "Rust prover", "checked", "Tests compare the Rust and Lean implementations. No theorem equates them.", limits),
            ], "statements": [complete],
        },
        "guest": {
            "description": "The aggregation guest checks signatures, blob data and child proofs. Its theorems cover one node, not the entire recursion tree.",
            "steps": [
                step(vm, "Guest source", "untrusted", "The zkDSL source describes the computation. The guest theorem concerns the program that runs.", "guests/lean_ethereum.py"),
                step(vm, "Node relation", "proved", "The statement binds the claims and the deferred bytecode claim. Its witness supplies signatures, blob data and children.", "formal/Spec/Guest/Node.lean"),
                step(vm, "Witness decoder", "proved", guest["gloss"], guest["path"]),
                step(vm, "Recursion", "trusted", "Composition across the tree relies on the random-permutation assumption at each level.", limits),
            ],
            "statements": [guest, security("GuestCompleteness", "LeanVM.Guest.Completeness.GuestExecutionComplete", "Execution succeeds for a witness satisfying the node relation and deployed limits."),
                           security("GuestSoundness", "LeanVM.Node.StatementDigestBinds", "The digest binds the statement and IV up to a Keccak collision."),
                           security("GuestSoundness", "LeanVM.Guest.Batch.BatchingSound", "The batching theorem bounds error in the random-permutation model.")],
        },
    }
    return pages
