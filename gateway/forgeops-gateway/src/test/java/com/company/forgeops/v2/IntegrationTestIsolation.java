package com.company.forgeops.v2;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;
import org.springframework.context.ApplicationContextInitializer;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.core.env.MapPropertySource;

/**
 * Keeps integration tests out of the developer's database and git repository.
 *
 * <p>Every Spring context started from {@code src/test} gets its own PostgreSQL schema and its own throwaway git
 * repository. Before this, {@code mvn verify} left durable work behind (queued runs, pending outbox events) that
 * the next run's reconciler replayed as if it were real, and Coding runs created worktrees and branches in the
 * developer's repository. The schema and the repository are removed when the JVM exits.
 *
 * <p>Registered for all tests through {@code META-INF/spring.factories}; it is never packaged with the application.
 */
public final class IntegrationTestIsolation implements ApplicationContextInitializer<ConfigurableApplicationContext> {

    private static final String PROPERTY_SOURCE = "integration-test-isolation";

    @Override
    public void initialize(ConfigurableApplicationContext context) {
        String schema = "it_" + Long.toUnsignedString(System.nanoTime(), 16);
        Path repository = createThrowawayRepository();
        Map<String, Object> properties = new LinkedHashMap<>();
        properties.put("spring.datasource.hikari.connection-init-sql", "CREATE SCHEMA IF NOT EXISTS " + schema);
        properties.put("spring.datasource.hikari.schema", schema);
        properties.put("forgeops.v2.registry.workspace-root", repository.toString());
        // first, so it also wins over the registry workspace a test class sets inline
        context.getEnvironment().getPropertySources().addFirst(new MapPropertySource(PROPERTY_SOURCE, properties));
        Runtime.getRuntime().addShutdownHook(new Thread(() -> cleanup(schema, repository), "integration-test-cleanup-" + schema));
    }

    private static Path createThrowawayRepository() {
        try {
            Path repository = Files.createTempDirectory("forgeops-it-repository-");
            git(repository, "init", "-q", "-b", "main");
            git(repository, "-c", "user.name=forgeops-it", "-c", "user.email=forgeops-it@localhost",
                    "commit", "-q", "--allow-empty", "-m", "init");
            return repository;
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        }
    }

    private static void git(Path repository, String... arguments) {
        try {
            List<String> command = new ArrayList<>(List.of("git", "-C", repository.toString()));
            command.addAll(List.of(arguments));
            Process process = new ProcessBuilder(command).redirectErrorStream(true).start();
            String output = new String(process.getInputStream().readAllBytes());
            if (process.waitFor() != 0) {
                throw new IllegalStateException("git " + String.join(" ", arguments) + " failed: " + output);
            }
        } catch (IOException failure) {
            throw new UncheckedIOException(failure);
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("interrupted while preparing the throwaway git repository", failure);
        }
    }

    private static void cleanup(String schema, Path repository) {
        String url = System.getenv("FORGEOPS_DB_URL");
        String user = System.getenv("FORGEOPS_DB_USER");
        String password = System.getenv("FORGEOPS_DB_PASSWORD");
        if (url != null && user != null) {
            try (var connection = DriverManager.getConnection(url, user, password); var statement = connection.createStatement()) {
                statement.execute("DROP SCHEMA IF EXISTS " + schema + " CASCADE");
            } catch (SQLException unavailable) {
                // the database is already gone or unreachable: there is nothing left to clean
            }
        }
        try (Stream<Path> paths = Files.walk(repository)) {
            paths.sorted(Comparator.reverseOrder()).forEach(path -> path.toFile().delete());
        } catch (IOException ignored) {
            // a leftover temp directory is harmless
        }
    }
}
