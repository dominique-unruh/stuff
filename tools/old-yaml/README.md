# Differential testing against the old (Scala) server

The new server must read and write item YAML files exactly like the old Scala/Play server
(moultingyaml + SnakeYAML 2.x). This directory contains the tooling that was used to check that,
by running the **old server's own code** on random inputs.

`test/fixtures/old-yaml-corpus.json` (used by `test/oldYamlCompat.test.ts`) was generated with it.

## Usage

1. Build the old server (from git history, the last commit before the TypeScript rewrite):
   `git worktree add /tmp/old-stuff <commit>` and run `sbt dist` there; unzip
   `server/target/universal/server-0.1.0-SNAPSHOT.zip`. The jars are in `server-0.1.0-SNAPSHOT/lib`.
2. Generate random inputs (JSON, which is valid YAML):
   `python3 tools/old-yaml/gen.py /tmp/corpus 20000 <seed>`
3. Run the old code on them (writes `*.out`: old output; `*.out2`: old output after re-reading `*.out`):
   `java -cp "<old-dist>/lib/*" tools/old-yaml/OldYaml.java /tmp/corpus`
4. Compare with the new implementation:
   `OLD_YAML_CORPUS_DIR=/tmp/corpus npx vitest run test/oldYamlCompat.test.ts`

The test checks for every input that
* the new writer produces the same bytes as the old server,
* the new reader reads the old server's output like the old server does
  (`*.out2`; SnakeYAML is not round-trip stable for some characters such as U+0085), and
* the new reader reads the flow-style input like the old server does.
