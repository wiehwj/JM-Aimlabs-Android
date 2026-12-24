# Android release signing

The public repository never contains a private signing key or password.

For a workstation, copy `local.properties.example` to the ignored
`android/signing/local.properties`, then point `storeFile` at a keystore stored
outside the repository. CI and release automation must inject:

- `JM_ANDROID_SIGNING_STORE`
- `JM_ANDROID_SIGNING_STORE_PASSWORD`
- `JM_ANDROID_SIGNING_KEY_ALIAS`
- `JM_ANDROID_SIGNING_KEY_PASSWORD`

Keep the release keystore in an encrypted, access-controlled backup. Losing it
means future APK builds cannot update installed copies in place. Never rotate
the public release identity without a documented migration plan.
