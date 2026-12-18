import { describe, expect, it } from "vitest";
import { connectionHint } from "./connectionHint";

const https = { protocol: "https:" };
const http = { protocol: "http:" };

describe("connectionHint", () => {
  it("says nothing on a plain HTTP page", () => {
    expect(connectionHint("bolt://db.example.com:7687", http)).toBeNull();
  });

  it("asks for encryption for other machines on an HTTPS page", () => {
    expect(connectionHint("bolt://db.example.com:7687", https)).toBe(
      "needsTls"
    );
    expect(connectionHint("neo4j://10.0.0.5", https)).toBe("needsTls");
  });

  it("is fine with encrypted schemes", () => {
    expect(
      connectionHint("neo4j+s://abc.databases.neo4j.io", https)
    ).toBeNull();
    expect(connectionHint("bolt+ssc://db.example.com", https)).toBeNull();
  });

  it("knows local servers", () => {
    expect(connectionHint("bolt://localhost:7687", https)).toBe(
      "localFromHttps"
    );
    expect(connectionHint("bolt://127.0.0.1:7687", https)).toBe(
      "localFromHttps"
    );
    expect(connectionHint("bolt://[::1]:7687", https)).toBe("localFromHttps");
  });

  it("ignores what it cannot read", () => {
    expect(connectionHint("localhost:7687", https)).toBeNull();
  });
});
