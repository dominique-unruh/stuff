// Differential-testing harness: runs the OLD server's YAML code (moultingyaml + SnakeYAML).
// Usage: java -cp "<old-dist>/lib/*" OldYaml.java <dir>
// For every <dir>/*.in : parse with old YamlDb.parse, write old prettyPrint to <name>.out,
// or the exception to <name>.err
import java.nio.file.*;
import java.util.stream.*;

public class OldYaml {
    public static void main(String[] args) throws Exception {
        Path dir = Path.of(args[0]);
        try (Stream<Path> s = Files.list(dir)) {
            for (Path p : s.filter(x -> x.toString().endsWith(".in")).toList()) {
                String base = p.toString().substring(0, p.toString().length() - 3);
                Files.deleteIfExists(Path.of(base + ".out"));
                Files.deleteIfExists(Path.of(base + ".err"));
                try {
                    Object item = de.unruh.stuff.db.YamlDb$.MODULE$.parse(Files.readString(p));
                    String out = de.unruh.stuff.YamlRW.itemFormat$.MODULE$
                            .write((de.unruh.stuff.shared.Item) item).prettyPrint();
                    Files.writeString(Path.of(base + ".out"), out);
                    // Second round: how the old server reads its own output
                    Object item2 = de.unruh.stuff.db.YamlDb$.MODULE$.parse(out);
                    String out2 = de.unruh.stuff.YamlRW.itemFormat$.MODULE$
                            .write((de.unruh.stuff.shared.Item) item2).prettyPrint();
                    Files.writeString(Path.of(base + ".out2"), out2);
                } catch (Throwable t) {
                    Files.writeString(Path.of(base + ".err"), t.toString());
                }
            }
        }
    }
}
