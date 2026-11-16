// SPDX-License-Identifier: AGPL-3.0-only
import { describe, expect, it } from "vitest";

import { createLogger } from "./logger";

describe("createLogger", () => {
  it("writes JSON lines and never writes credentials, cookies or emails", () => {
    const lines: string[] = [];
    const logger = createLogger({
      level: "info",
      service: "test",
      destination: { write: (line: string) => void lines.push(line) },
    });
    logger.info(
      {
        tenantId: "t1",
        email: "ana@example.org",
        password: "hunter2-hunter2",
        headers: { authorization: "Bearer secret", cookie: "session=abc" },
      },
      "request handled",
    );
    const output = lines.join("");
    expect(JSON.parse(output)).toMatchObject({ service: "test", tenantId: "t1", msg: "request handled" });
    for (const secret of ["ana@example.org", "hunter2-hunter2", "Bearer secret", "session=abc"]) {
      expect(output).not.toContain(secret);
    }
  });
});
