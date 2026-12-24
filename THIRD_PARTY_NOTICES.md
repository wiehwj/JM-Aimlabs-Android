# Third-party notices

This project depends on third-party software. The APK build retains package
license files from Python `dist-info` metadata and Android AAR resources. The
main runtime components are listed below; consult each distributed package for
its complete notice text.

| Component | Project | License |
| --- | --- | --- |
| JMComic-Crawler-Python / jmcomic | <https://github.com/hect0x7/JMComic-Crawler-Python> | MIT |
| Pillow | <https://github.com/python-pillow/Pillow> | MIT-CMU |
| PyCryptodome | <https://github.com/Legrandin/pycryptodome> | BSD / public-domain components |
| PyYAML | <https://github.com/yaml/pyyaml> | MIT |
| requests | <https://github.com/psf/requests> | Apache-2.0 |
| urllib3 | <https://github.com/urllib3/urllib3> | MIT |
| certifi | <https://github.com/certifi/python-certifi> | MPL-2.0 |
| idna | <https://github.com/kjd/idna> | BSD-3-Clause |
| charset-normalizer | <https://github.com/jawah/charset_normalizer> | MIT |
| img2pdf | <https://gitlab.mister-muffin.de/josch/img2pdf> | LGPL-3.0-or-later |
| zhconv | <https://github.com/GotoYuan/zhconv> | GPL-2.0-or-later |
| AndroidX / Material Components | <https://github.com/androidx/androidx> | Apache-2.0 |

The `img2pdf` Android repack includes the LGPL-3.0 text in
`tools/licenses/LGPL-3.0.txt` and inside the distributed wheel. `zhconv` is
built from its published source distribution and retains its package license.
The project-authored `curl_cffi` compatibility layer is distributed under the
project MIT license.

These components are used under their respective licenses; this notice does
not change their license terms or imply endorsement.

JM-Aimlabs is an Android adaptation and is not the official Android client of
JMComic-Crawler-Python. The upstream project is maintained separately at
<https://github.com/hect0x7/JMComic-Crawler-Python>.
