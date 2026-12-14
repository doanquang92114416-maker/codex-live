# Third-party components

The Windows edition bundles unmodified Node.js v22.22.3 for Windows x64. The Node.js license and notices are in node-LICENSE.txt. The runtime is available from https://nodejs.org/dist/v22.22.3/ and its corresponding source from https://github.com/nodejs/node/tree/v22.22.3.

The application uses markdown-it and QRCode from qrcode-terminal, including their licenses in vendor. The Node.js dependencies, versioned in package-lock.json, ship with their own source, package metadata and license notices under node_modules. An additional copy of the http_ece license is included here.

Sharp and its Windows binaries are distributed unmodified. They use dynamically loaded libraries, including libvips, under their respective licenses. See the included @img/sharp-win32-x64/README.md and versions.json for library versions and corresponding notices. The runtime exposes the separate DLLs in the extracted node_modules/@img/sharp-win32-x64/lib directory. Users can replace these libraries with compatible versions and reverse engineer modifications for debugging. No additional restrictions are imposed on these components. GPLv3 and LGPLv3 texts are included.

- [Sharp](https://github.com/lovell/sharp)
- [libvips source](https://github.com/libvips/libvips/releases)
- [Sharp prebuilt library build scripts, source URLs and patches](https://github.com/lovell/sharp-libvips)
- [Web Push source](https://github.com/web-push-libs/web-push)
- [Forge](https://github.com/digitalbazaar/forge)
