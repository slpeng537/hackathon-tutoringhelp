import { build } from 'esbuild';
const result = await build({ entryPoints: ['frontend/reels.jsx'], bundle: true, outfile: 'public/build/reels.js', format: 'iife', platform: 'browser', target: ['safari16', 'chrome110'], minify: true, sourcemap: false, metafile: true, define: { 'process.env.NODE_ENV': '"production"' } });
if (Object.keys(result.metafile.inputs).some(path => /lib\/(?:ai|env|store)|node_modules\/openai\//.test(path))) throw new Error('Server-only code entered the frontend bundle');
console.log('Reel player built.');
