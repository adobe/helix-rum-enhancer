## [2.53.1](https://github.com/adobe/helix-rum-enhancer/compare/v2.53.0...v2.53.1) (2026-12-01)


### Bug Fixes

* **build:** avoid checksum write race between map and production bundles ([#650](https://github.com/adobe/helix-rum-enhancer/issues/650)) ([25c74cd](https://github.com/adobe/helix-rum-enhancer/commit/25c74cd10f82a07cd8e30a9ca3026fdc4c266266))
* **form:** count the successful retry and wait for Marketo's validation ([3244d7b](https://github.com/adobe/helix-rum-enhancer/commit/3244d7b0896958c019dc58aa2c681eb2ef0c4eee))
* **form:** de-duplicate field errors by element, not by selector ([366f4a4](https://github.com/adobe/helix-rum-enhancer/commit/366f4a41c0d564cebc9575b1190dc7a27bd0b56e))
* **form:** detect Marketo .mktoInvalid as a validation failure ([4fb89eb](https://github.com/adobe/helix-rum-enhancer/commit/4fb89ebc95b85533d74a6c3579801ecb77448e1b))
* **form:** report each field error once per form ([80da8e5](https://github.com/adobe/helix-rum-enhancer/commit/80da8e58210215fbf213c2df409fd7d9361ef818))
