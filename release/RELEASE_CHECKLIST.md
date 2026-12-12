# Publishing SurfFlow

1. Match the version in `manifest.json`, `package.json`, the README badge and ZIP links. Update the [changelog](../docs/CHANGELOG.md) and [release notes](GITHUB_RELEASE.md).
2. When refreshing `public_suffix_list.dat`, use the [official list](https://publicsuffix.org/list/public_suffix_list.dat). Keep the license notice and both sections of the list.
3. Run `npm run release`. Compare the ZIP with its SHA-256 file and verify every extracted file against `dist/release-manifest.json`.
4. Run the [browser checks](../docs/TESTING.md) with `EXTENSION_ROOT` set to the extracted package. Verify an upgrade in a separate test profile and confirm that domains, profiles and the selected server survive.
5. Save the release validation summary under `release/validation/`. Use the exact archive version and SHA-256.
6. Push the verified commit. Create a GitHub release tagged `vX.Y.Z` at that commit. Attach the versioned ZIP, its matching `.sha256` file and `release-manifest.json`. Check that the README download link points to the published package.

Browser tests use local servers. They do not measure the availability of any external proxy provider or the Tor network.
