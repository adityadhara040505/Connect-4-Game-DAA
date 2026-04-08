#!/usr/bin/env node
/**
 * Aggressively compress Q-table by keeping only top N states
 * sorted by max absolute Q-value (most "learned" states).
 */
const fs = require('fs');
const path = require('path');

const inputPath = path.join(__dirname, '..', 'public', 'q-table.json');
const outputPath = inputPath;

console.log('Loading Q-table...');
const qTable = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
const totalStates = Object.keys(qTable).length;
console.log(`Total states: ${totalStates}`);

// Score each state by max absolute Q-value
const scored = [];
for (const state of Object.keys(qTable)) {
    const actions = qTable[state];
    const vals = Object.values(actions);
    const maxAbs = Math.max(...vals.map(Math.abs));
    scored.push({ state, maxAbs, actions });
}

// Sort by importance (highest maxAbs first)
scored.sort((a, b) => b.maxAbs - a.maxAbs);

// Keep top 100k states (should be ~5-6MB)
const keepCount = Math.min(100000, scored.length);
const pruned = {};

for (let i = 0; i < keepCount; i++) {
    const { state, actions } = scored[i];
    const rounded = {};
    for (const [a, v] of Object.entries(actions)) {
        const r = Math.round(v * 100) / 100;
        if (Math.abs(r) > 0.01) {
            rounded[a] = r;
        }
    }
    if (Object.keys(rounded).length > 0) {
        pruned[state] = rounded;
    }
}

const kept = Object.keys(pruned).length;
console.log(`Keeping top ${keepCount} states: ${kept} after rounding`);

const json = JSON.stringify(pruned);
const sizeKB = (json.length / 1024).toFixed(1);
const sizeMB = (json.length / 1024 / 1024).toFixed(2);
console.log(`Output size: ${sizeKB} KB (${sizeMB} MB)`);

fs.writeFileSync(outputPath, json, 'utf8');
console.log(`Saved to: ${outputPath}`);
