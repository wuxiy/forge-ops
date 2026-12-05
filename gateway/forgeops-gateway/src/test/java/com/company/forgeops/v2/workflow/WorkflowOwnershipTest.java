package com.company.forgeops.v2.workflow;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/**
 * Only this package may change a Feedback's state or current cycle. The mutators on Feedback are public because
 * the domain package cannot see this one, so the boundary is enforced here against the sources that call them.
 */
class WorkflowOwnershipTest {

    private static final Pattern MUTATION = Pattern.compile("\\.(transitionTo|moveToCycle)\\(");

    @Test
    void onlyTheWorkflowPackageChangesFeedbackState() throws IOException {
        Path sources = Path.of("src", "main", "java");
        List<String> offenders = new ArrayList<>();
        try (Stream<Path> files = Files.walk(sources)) {
            files.filter(path -> path.toString().endsWith(".java")).forEach(file -> {
                Path relative = sources.relativize(file);
                if (relative.toString().replace('\\', '/').contains("/workflow/")) {
                    return;
                }
                try {
                    List<String> lines = Files.readAllLines(file);
                    for (int i = 0; i < lines.size(); i++) {
                        String line = lines.get(i).strip();
                        if (!line.startsWith("//") && !line.startsWith("*") && MUTATION.matcher(line).find()) {
                            offenders.add(relative + ":" + (i + 1));
                        }
                    }
                } catch (IOException failure) {
                    throw new UncheckedIOException(failure);
                }
            });
        }
        assertTrue(offenders.isEmpty(), () -> "Feedback state is changed outside workflow/: " + offenders);
    }
}
