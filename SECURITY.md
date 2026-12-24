# Security policy

## Supported versions

Security fixes target the latest published Android release and the current
`main` branch.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting on this repository. Do not
open a public issue for:

- signing keys or update-verification bypasses;
- login-session, Cookie, token, or password disclosure;
- path traversal, arbitrary file access, or unsafe WebView navigation;
- malicious archive/resource exhaustion;
- account-action CSRF or XSS.

Include the affected version, Android version, reproduction steps, and the
minimum data needed to prove the issue. Do not include real credentials,
Cookies, JWTs, or private account content.

## Release security

Private signing material is never committed. Public builds are produced with a
release-only keystore stored outside the repository and backed up in encrypted
storage. Dependencies and downloaded build tools are pinned by version and
SHA-256.

## Android native-wheel constraints

Several Python packages must come from Chaquopy's Android wheel repository.
Its `pypi-13.1` index currently supplies only older native builds for Pillow,
PyCryptodome and PyYAML. Dependabot advisories against those PyPI release
numbers are reviewed, but upgrading only the requirement comment does not
upgrade the APK. Compatible updates require a newly published Android wheel or
a separately built and reviewed wheel; the project does not silently replace
the pinned artifact URL.
