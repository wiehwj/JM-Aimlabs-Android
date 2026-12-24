# Third-party notices

This project depends on third-party software. The APK build retains package
license files from Python `dist-info` metadata and Android AAR resources. The
main runtime components are listed below; consult each distributed package for
its complete notice text.

| Component | License |
| --- | --- |
| jmcomic | MIT |
| Pillow | MIT-CMU |
| PyCryptodome | BSD / public-domain components |
| PyYAML | MIT |
| requests | Apache-2.0 |
| urllib3 | MIT |
| certifi | MPL-2.0 |
| idna | BSD-3-Clause |
| charset-normalizer | MIT |
| img2pdf | LGPL-3.0-or-later |
| zhconv | GPL-2.0-or-later |
| AndroidX / Material Components | Apache-2.0 |

The `img2pdf` Android repack includes the LGPL-3.0 text in
`tools/licenses/LGPL-3.0.txt` and inside the distributed wheel. `zhconv` is
built from its published source distribution and retains its package license.
The project-authored `curl_cffi` compatibility layer is distributed under the
project MIT license.

These components are used under their respective licenses; this notice does
not change their license terms or imply endorsement.
