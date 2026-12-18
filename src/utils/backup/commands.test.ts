import { describe, expect, it } from "vitest";
import {
  backupCommands,
  type CommandOptions,
  imageTag,
  quote,
} from "./commands";

const base: CommandOptions = {
  setup: "compose",
  shell: "bash",
  edition: "community",
  version: "5.26.35",
  database: "neo4j",
  service: "neo4j",
  folder: "backups",
  stamp: "2026-12-18",
};

const commands = (
  o: Partial<CommandOptions>,
  part: "backup" | "restore" = "backup"
) => backupCommands({ ...base, ...o })[part].map((s) => s.command);

describe("backupCommands", () => {
  it("dumps with Docker Compose while the server is stopped", () => {
    expect(commands({})).toEqual([
      "docker compose stop neo4j",
      "mkdir -p backups/2026-12-18",
      'docker compose run --rm --no-deps -v "$(pwd)/backups:/backups" neo4j neo4j-admin database dump neo4j --to-path=/backups/2026-12-18',
      "docker compose start neo4j",
    ]);
    expect(commands({}, "restore")[1]).toBe(
      'docker compose run --rm --no-deps -v "$(pwd)/backups:/backups" neo4j neo4j-admin database load neo4j --from-path=/backups/2026-12-18 --overwrite-destination=true'
    );
  });

  it("speaks PowerShell", () => {
    const [, mkdir, dump] = commands({ shell: "powershell" });
    expect(mkdir).toBe(
      "New-Item -ItemType Directory -Force backups/2026-12-18 | Out-Null"
    );
    // biome-ignore lint/suspicious/noTemplateCurlyInString: PowerShell's variable, not a template
    expect(dump).toContain('-v "${PWD}/backups:/backups"');
  });

  it("uses the server's image for a plain container", () => {
    expect(commands({ setup: "docker", service: "my-neo" })[2]).toBe(
      'docker run --rm --volumes-from my-neo -v "$(pwd)/backups:/backups" neo4j:5.26 neo4j-admin database dump neo4j --to-path=/backups/2026-12-18'
    );
  });

  it("runs as the neo4j user on a Linux service", () => {
    const steps = commands({ setup: "service", folder: "/var/backups/neo4j" });
    expect(steps[0]).toBe("sudo systemctl stop neo4j");
    expect(steps[2]).toBe(
      "sudo -u neo4j neo4j-admin database dump neo4j --to-path=/var/backups/neo4j/2026-12-18"
    );
  });

  it("backs up Enterprise online and restores with the database stopped", () => {
    const plan = backupCommands({ ...base, edition: "enterprise" });
    expect(plan.backup.map((s) => s.command)).toContain(
      "docker compose exec neo4j neo4j-admin database backup neo4j --to-path=/backups/2026-12-18"
    );
    expect(plan.restore.map((s) => s.command)).toEqual([
      "STOP DATABASE `neo4j`;",
      "docker compose exec neo4j neo4j-admin database restore --from-path='/backups/2026-12-18/neo4j*.backup' --overwrite-destination=true neo4j",
      "START DATABASE `neo4j`;",
    ]);
    expect(plan.notes).toContain("online");
  });

  it("points Aura to its console and uploads a dump", () => {
    const plan = backupCommands({
      ...base,
      setup: "aura",
      uri: "neo4j+s://abc.databases.neo4j.io",
    });
    expect(plan.backup.every((s) => !s.command)).toBe(true);
    expect(plan.restore[1].command).toBe(
      "neo4j-admin database upload neo4j --from-path=backups/2026-12-18 --to-uri=neo4j+s://abc.databases.neo4j.io --overwrite-destination=true"
    );
  });

  it("does not guess commands for Neo4j 4", () => {
    expect(backupCommands({ ...base, version: "4.4.30" })).toEqual({
      backup: [],
      restore: [],
      notes: ["version4"],
    });
  });

  it("quotes names with blanks", () => {
    expect(commands({ database: "my db" })[2]).toContain("dump 'my db'");
    expect(quote("it's", "powershell")).toBe("'it''s'");
    expect(imageTag("2025.06.1", "enterprise")).toBe("2025.06-enterprise");
  });
});
