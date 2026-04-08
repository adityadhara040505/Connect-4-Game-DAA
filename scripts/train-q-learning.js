#!/usr/bin/env node
/**
 * Q-Learning Training Script for Connect-4
 * 
 * Trains a Q-Learning agent by self-play and minimax opponents.
 * Outputs a compressed Q-table as JSON for browser use.
 * 
 * Usage: node scripts/train-q-learning.js
 */

const fs = require('fs');
const path = require('path');

const ROWS = 6;
const COLS = 7;
const PLAYER = 1;
const AI = 2;

// --- Board utilities ---
function createBoard() {
    return Array(ROWS).fill(null).map(() => Array(COLS).fill(0));
}

function getValidMoves(board) {
    return board[0].map((_, i) => i).filter(c => board[0][c] === 0);
}

function dropPiece(board, col, player) {
    const newBoard = board.map(r => [...r]);
    for (let r = ROWS - 1; r >= 0; r--) {
        if (newBoard[r][col] === 0) {
            newBoard[r][col] = player;
            return newBoard;
        }
    }
    return null;
}

function checkWin(board) {
    for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS - 3; c++)
            if (board[r][c] !== 0 && board[r][c] === board[r][c + 1] && board[r][c] === board[r][c + 2] && board[r][c] === board[r][c + 3])
                return board[r][c];
    for (let r = 0; r < ROWS - 3; r++)
        for (let c = 0; c < COLS; c++)
            if (board[r][c] !== 0 && board[r][c] === board[r + 1][c] && board[r][c] === board[r + 2][c] && board[r][c] === board[r + 3][c])
                return board[r][c];
    for (let r = 3; r < ROWS; r++)
        for (let c = 0; c < COLS - 3; c++)
            if (board[r][c] !== 0 && board[r][c] === board[r - 1][c + 1] && board[r][c] === board[r - 2][c + 2] && board[r][c] === board[r - 3][c + 3])
                return board[r][c];
    for (let r = 0; r < ROWS - 3; r++)
        for (let c = 0; c < COLS - 3; c++)
            if (board[r][c] !== 0 && board[r][c] === board[r + 1][c + 1] && board[r][c] === board[r + 2][c + 2] && board[r][c] === board[r + 3][c + 3])
                return board[r][c];
    return null;
}

function isDraw(board) {
    return board[0].every(cell => cell !== 0);
}

// --- Compact state key ---
// Encode the board as a string for Q-table key
function boardKey(board) {
    return board.map(r => r.join('')).join('');
}

// --- Scoring heuristic for minimax opponent ---
function getScore(window, piece) {
    let score = 0;
    const opp = piece === PLAYER ? AI : PLAYER;
    const count = window.filter(i => i === piece).length;
    const empty = window.filter(i => i === 0).length;
    const oppCount = window.filter(i => i === opp).length;
    if (count === 4) score += 100000;
    else if (count === 3 && empty === 1) score += 500;
    else if (count === 2 && empty === 2) score += 50;
    if (oppCount === 3 && empty === 1) score -= 800;
    return score;
}

function scoreBoard(board, piece) {
    let score = 0;
    const center = Math.floor(COLS / 2);
    score += board.map(r => r[center]).filter(i => i === piece).length * 6;
    for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS - 3; c++)
            score += getScore([board[r][c], board[r][c + 1], board[r][c + 2], board[r][c + 3]], piece);
    for (let c = 0; c < COLS; c++)
        for (let r = 0; r < ROWS - 3; r++)
            score += getScore([board[r][c], board[r + 1][c], board[r + 2][c], board[r + 3][c]], piece);
    for (let r = 0; r < ROWS - 3; r++)
        for (let c = 0; c < COLS - 3; c++)
            score += getScore([board[r][c], board[r + 1][c + 1], board[r + 2][c + 2], board[r + 3][c + 3]], piece);
    for (let r = 0; r < ROWS - 3; r++)
        for (let c = 0; c < COLS - 3; c++)
            score += getScore([board[r + 3][c], board[r + 2][c + 1], board[r + 1][c + 2], board[r][c + 3]], piece);
    return score;
}

function minimax(board, depth, alpha, beta, maximizing) {
    const valid = getValidMoves(board);
    const result = checkWin(board);
    if (depth === 0 || result || valid.length === 0) {
        if (result === AI) return [null, 10000000];
        if (result === PLAYER) return [null, -10000000];
        if (valid.length === 0) return [null, 0];
        return [null, scoreBoard(board, AI)];
    }
    if (maximizing) {
        let value = -Infinity;
        let col = valid[Math.floor(Math.random() * valid.length)];
        for (const c of valid) {
            const nb = dropPiece(board, c, AI);
            const s = minimax(nb, depth - 1, alpha, beta, false)[1];
            if (s > value) { value = s; col = c; }
            alpha = Math.max(alpha, value);
            if (alpha >= beta) break;
        }
        return [col, value];
    } else {
        let value = Infinity;
        let col = valid[Math.floor(Math.random() * valid.length)];
        for (const c of valid) {
            const nb = dropPiece(board, c, PLAYER);
            const s = minimax(nb, depth - 1, alpha, beta, true)[1];
            if (s < value) { value = s; col = c; }
            beta = Math.min(beta, value);
            if (alpha >= beta) break;
        }
        return [col, value];
    }
}

// --- Q-Learning Agent ---
class QLearningAgent {
    constructor(alpha = 0.3, gamma = 0.95, epsilon = 1.0, epsilonDecay = 0.9999, epsilonMin = 0.05) {
        this.qTable = {};  // { stateKey: { action: qValue } }
        this.alpha = alpha;      // learning rate
        this.gamma = gamma;      // discount factor
        this.epsilon = epsilon;  // exploration rate
        this.epsilonDecay = epsilonDecay;
        this.epsilonMin = epsilonMin;
    }

    getQ(state, action) {
        if (!this.qTable[state]) return 0;
        return this.qTable[state][action] || 0;
    }

    setQ(state, action, value) {
        if (!this.qTable[state]) this.qTable[state] = {};
        this.qTable[state][action] = value;
    }

    chooseAction(board) {
        const valid = getValidMoves(board);
        if (valid.length === 0) return null;

        // Epsilon-greedy
        if (Math.random() < this.epsilon) {
            return valid[Math.floor(Math.random() * valid.length)];
        }

        const state = boardKey(board);
        let bestAction = valid[0];
        let bestValue = -Infinity;
        for (const a of valid) {
            const q = this.getQ(state, a);
            if (q > bestValue) {
                bestValue = q;
                bestAction = a;
            }
        }
        return bestAction;
    }

    update(state, action, reward, nextState, nextValidMoves) {
        const currentQ = this.getQ(state, action);
        let maxNextQ = 0;
        if (nextValidMoves && nextValidMoves.length > 0) {
            maxNextQ = Math.max(...nextValidMoves.map(a => this.getQ(nextState, a)));
        }
        const newQ = currentQ + this.alpha * (reward + this.gamma * maxNextQ - currentQ);
        this.setQ(state, action, newQ);
    }

    decayEpsilon() {
        this.epsilon = Math.max(this.epsilonMin, this.epsilon * this.epsilonDecay);
    }
}

// --- Training ---
function trainAgent(episodes = 150000) {
    const agent = new QLearningAgent();

    let aiWins = 0, playerWins = 0, draws = 0;
    const logInterval = 10000;

    for (let ep = 0; ep < episodes; ep++) {
        let board = createBoard();
        const trajectory = []; // store (state, action) pairs for AI
        let gameOver = false;

        // Randomly decide who goes first
        let currentTurn = Math.random() < 0.5 ? PLAYER : AI;

        while (!gameOver) {
            if (currentTurn === AI) {
                const state = boardKey(board);
                const action = agent.chooseAction(board);
                if (action === null) { draws++; gameOver = true; break; }

                const newBoard = dropPiece(board, action, AI);
                trajectory.push({ state, action });

                const win = checkWin(newBoard);
                if (win === AI) {
                    // AI wins - reward all moves in trajectory
                    for (let i = trajectory.length - 1; i >= 0; i--) {
                        const reward = 1.0 * Math.pow(agent.gamma, trajectory.length - 1 - i);
                        agent.update(trajectory[i].state, trajectory[i].action, reward, '', []);
                    }
                    aiWins++;
                    gameOver = true;
                } else if (isDraw(newBoard)) {
                    // Draw
                    for (let i = trajectory.length - 1; i >= 0; i--) {
                        agent.update(trajectory[i].state, trajectory[i].action, 0.3, '', []);
                    }
                    draws++;
                    gameOver = true;
                } else {
                    board = newBoard;
                    currentTurn = PLAYER;
                }
            } else {
                // Opponent plays
                let opponentCol;

                // Mix of strategies for opponent:
                // 50% random, 30% greedy, 20% minimax(depth 2)
                const r = Math.random();
                const valid = getValidMoves(board);

                if (r < 0.4) {
                    // Random
                    opponentCol = valid[Math.floor(Math.random() * valid.length)];
                } else if (r < 0.7) {
                    // Greedy: immediate best score for opponent
                    let bestScore = -Infinity;
                    opponentCol = valid[0];
                    for (const c of valid) {
                        const nb = dropPiece(board, c, PLAYER);
                        const s = scoreBoard(nb, PLAYER);
                        if (s > bestScore) { bestScore = s; opponentCol = c; }
                    }
                } else {
                    // Minimax depth 2
                    const [col] = minimax(board, 2, -Infinity, Infinity, false);
                    opponentCol = col !== null ? col : valid[Math.floor(Math.random() * valid.length)];
                }

                const newBoard = dropPiece(board, opponentCol, PLAYER);
                const win = checkWin(newBoard);
                if (win === PLAYER) {
                    // Player wins - penalize AI's last moves
                    for (let i = trajectory.length - 1; i >= 0; i--) {
                        const penalty = -1.0 * Math.pow(agent.gamma, trajectory.length - 1 - i);
                        agent.update(trajectory[i].state, trajectory[i].action, penalty, '', []);
                    }
                    playerWins++;
                    gameOver = true;
                } else if (isDraw(newBoard)) {
                    for (let i = trajectory.length - 1; i >= 0; i--) {
                        agent.update(trajectory[i].state, trajectory[i].action, 0.3, '', []);
                    }
                    draws++;
                    gameOver = true;
                } else {
                    board = newBoard;
                    currentTurn = AI;
                }
            }
        }

        agent.decayEpsilon();

        if ((ep + 1) % logInterval === 0) {
            const total = aiWins + playerWins + draws;
            console.log(`Episode ${ep + 1}/${episodes} | AI: ${aiWins} (${(aiWins / total * 100).toFixed(1)}%) | Opp: ${playerWins} (${(playerWins / total * 100).toFixed(1)}%) | Draw: ${draws} | Q-table size: ${Object.keys(agent.qTable).length} | ε: ${agent.epsilon.toFixed(4)}`);
            aiWins = 0; playerWins = 0; draws = 0;
        }
    }

    return agent;
}

// --- Prune and export Q-table ---
function exportQTable(agent, outputPath) {
    const qTable = agent.qTable;
    const entries = Object.keys(qTable).length;
    console.log(`\nTotal Q-table states: ${entries}`);

    // Prune states with very low visit counts (all near-zero Q-values)
    const pruned = {};
    let kept = 0;
    for (const state of Object.keys(qTable)) {
        const actions = qTable[state];
        const vals = Object.values(actions);
        const maxAbs = Math.max(...vals.map(Math.abs));
        if (maxAbs > 0.01) {
            // Round values to 3 decimal places to save space
            const rounded = {};
            for (const [a, v] of Object.entries(actions)) {
                rounded[a] = Math.round(v * 1000) / 1000;
            }
            pruned[state] = rounded;
            kept++;
        }
    }

    console.log(`After pruning: ${kept} states (removed ${entries - kept})`);

    const json = JSON.stringify(pruned);
    const sizeKB = (json.length / 1024).toFixed(1);
    console.log(`Output size: ${sizeKB} KB`);

    fs.writeFileSync(outputPath, json, 'utf8');
    console.log(`Q-table saved to: ${outputPath}`);
}

// --- Main ---
console.log('=== Connect-4 Q-Learning Training ===');
console.log('Training 150,000 episodes...\n');

const agent = trainAgent(150000);
const outputPath = path.join(__dirname, '..', 'public', 'q-table.json');
exportQTable(agent, outputPath);

console.log('\n✅ Training complete! Q-table ready for browser use.');
