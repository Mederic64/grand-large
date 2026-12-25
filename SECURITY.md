# Security

Grand Large processes local inventory data in the browser. Treat JSON and ZIP backups as untrusted input unless you know their origin. Never import a backup from a stranger into your only working copy. Keep a complete backup before updating or restoring.

Please report vulnerabilities privately using your hosting platform's private vulnerability-reporting feature if enabled, or contact the maintainer through an agreed private channel. Do not include exploit payloads, personal inventory exports, tokens, credentials, or game screenshots in public issues. Share minimal synthetic reproduction steps. No response-time guarantee is made.

The public edition does not require network access, and its CSP denies scripted connections. Do not weaken that policy or introduce remote script execution without a justified security review. Local resource JSON should be parsed as data, never evaluated as executable code.

The repository audit script checks common accidental leaks. It is not a comprehensive vulnerability scan, secret scanner, or legal compliance guarantee. Review staged files and use platform secret-scanning tools before pushing.
