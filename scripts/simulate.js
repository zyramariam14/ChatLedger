import { build } from './payload.js';
const text = process.argv[2] ?? 'anna 1kg chocolate truffle venum tomorrow 5 ku';
const res = await fetch(`http://localhost:${process.env.PORT || 3000}/webhook`, build(text));
console.log(res.status, await res.text());
