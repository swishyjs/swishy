// dist/swishy.iife.js: core + every optional module (the default <script> and CDN file).
import { autoplay } from './autoplay.js';
import { boot } from './boot.js';
import { row } from './row.js';
import { swipe } from './swipe.js';
import { use } from './swishy.js';

use(row);
use(swipe);
use(autoplay);
boot();
