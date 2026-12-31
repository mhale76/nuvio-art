import java.nio.charset.StandardCharsets;
import java.nio.file.DirectoryStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Applies the edit files in a folder to TVphile's code. Run as: java Apply.java <edits folder> <code folder>.
 *
 * An edit file holds blocks: "@@ file: <path>" names the file for the blocks after it; then "@@ find", the exact lines
 * to look for, "@@ replace", the lines to put in their place, and "@@ end". The lines to find must be in the file
 * exactly once. If they are not (their code has changed), nothing more is done and the build stops with a message
 * saying which block, so a half-changed app is never built.
 */
public class Apply {
    public static void main(String[] args) throws Exception {
        Path edits = Paths.get(args[0]), root = Paths.get(args[1]);
        List<Path> files = new ArrayList<>();
        try (DirectoryStream<Path> ds = Files.newDirectoryStream(edits, "*.edit")) { for (Path p : ds) files.add(p); }
        Collections.sort(files);
        int done = 0;
        for (Path f : files) {
            String file = null;
            StringBuilder find = null, put = null;
            int mode = 0, n = 0;
            for (String line : Files.readAllLines(f, StandardCharsets.UTF_8)) {
                n++;
                if (line.startsWith("@@ file: ")) { file = line.substring(9).trim(); mode = 0; }
                else if (line.equals("@@ find")) { find = new StringBuilder(); put = null; mode = 1; }
                else if (line.equals("@@ replace")) { put = new StringBuilder(); mode = 2; }
                else if (line.equals("@@ end")) {
                    if (file == null || find == null || put == null) fail(f + " line " + n + ": a block is not complete");
                    Path target = root.resolve(file).normalize();
                    if (!target.startsWith(root.normalize())) fail(f + ": " + file + " is outside the code");
                    if (!Files.isRegularFile(target)) fail(f + ": no such file in their code: " + file);
                    String text = new String(Files.readAllBytes(target), StandardCharsets.UTF_8);
                    // Some of their files end lines the Windows way; the edit is matched and written the same way.
                    boolean crlf = text.contains("\r\n");
                    String want = crlf ? find.toString().replace("\n", "\r\n") : find.toString();
                    String with = crlf ? put.toString().replace("\n", "\r\n") : put.toString();
                    int at = text.indexOf(want), count = 0;
                    for (int i = at; i >= 0; i = text.indexOf(want, i + 1)) count++;
                    if (count != 1) fail(f.getFileName() + ": found " + count + " times (must be once) in " + file + ": " + find.toString().split("\n")[0].trim());
                    Files.write(target, (text.substring(0, at) + with + text.substring(at + want.length())).getBytes(StandardCharsets.UTF_8));
                    done++;
                    find = null; put = null; mode = 0;
                }
                else if (mode == 1) find.append(line).append('\n');
                else if (mode == 2) put.append(line).append('\n');
            }
        }
        if (done == 0) fail("no edits found in " + edits);
        System.out.println("applied " + done + " edits from " + files.size() + " files");
    }

    static void fail(String why) {
        System.out.println("EDIT FAILED: " + why);
        System.exit(2);
    }
}
