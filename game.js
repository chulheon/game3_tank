const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlayTitle');
const overlayDesc = document.getElementById('overlayDesc');
const startBtn = document.getElementById('startBtn');

// 게임 상태
let gameState = 'ready'; // 'ready', 'playing', 'clear', 'gameover'
let currentStage = 1;
let lastTime = 0;

// === 사운드 시스템 (Web Audio API) ===
let audioCtx = null;
let bgmTimer = null;
let moveSoundTimer = 0;

function initAudio() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
        audioCtx.resume();
    }
}

// 신나는 초원 배경음악 (8비트 스타일 멜로디 반복)
function startBGM() {
    initAudio();
    if (bgmTimer) return;

    const melody = [
        261.63, 329.63, 392.00, 329.63, // 도 미 솔 미
        293.66, 349.23, 440.00, 349.23, // 레 파 라 파
        329.63, 392.00, 523.25, 392.00, // 미 솔 도 솔
        392.00, 349.23, 329.63, 293.66  // 솔 파 미 레
    ];
    let noteIndex = 0;

    bgmTimer = setInterval(() => {
        if (gameState !== 'playing' || !audioCtx) return;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = melody[noteIndex];

        gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.28);

        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start();
        osc.stop(audioCtx.currentTime + 0.3);

        noteIndex = (noteIndex + 1) % melody.length;
    }, 320);
}

// 총알 쏠 때 효과음 ("팡!")
function playShootSound() {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(520, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(120, audioCtx.currentTime + 0.15);

    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.15);
}

// 탱크 움직일 때 효과음 ("두두두...")
function playMoveSound(dt) {
    if (!audioCtx) return;
    moveSoundTimer -= dt;
    if (moveSoundTimer > 0) return;
    moveSoundTimer = 140;

    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(75, audioCtx.currentTime);
    osc.frequency.linearRampToValueAtTime(55, audioCtx.currentTime + 0.08);

    gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.08);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.08);
}

// 총알 명중 효과음 ("퍽!")
function playHitSound() {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(180, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(40, audioCtx.currentTime + 0.18);

    gain.gain.setValueAtTime(0.14, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.18);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.18);
}

// 키보드 입력 상태
const keys = {};
window.addEventListener('keydown', (e) => {
    keys[e.code] = true;
    // 스페이스바나 방향키로 화면이 스크롤되는 것 방지
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
    }
});
window.addEventListener('keyup', (e) => {
    keys[e.code] = false;
});

// 배경 꽃/잔디 장식 (초원 느낌)
let grassDetails = [];
function initGrassDetails() {
    grassDetails = [];
    for (let i = 0; i < 100; i++) {
        grassDetails.push({
            x: Math.random() * canvas.width,
            y: Math.random() * canvas.height,
            type: Math.random() < 0.7 ? 'grass' : 'flower',
            color: Math.random() < 0.5 ? '#fff176' : '#f48fb1'
        });
    }
}

// 사각형 충돌 검사 도우미
function rectIntersect(a, b) {
    return (
        a.x < b.x + b.w &&
        a.x + a.w > b.x &&
        a.y < b.y + b.h &&
        a.y + a.h > b.y
    );
}

// 구조물: 돌벽 & 풀숲
let stoneWalls = [];
let bushes = [];
let bullets = [];
let enemies = [];
let player = null;

function createPlayer() {
    return {
        x: 80,
        y: canvas.height / 2 - 20,
        w: 40,
        h: 40,
        dir: 'right', // 마지막으로 움직인 방향
        hp: 100,
        maxHp: 100,
        mp: 100,
        maxMp: 100,
        baseSpeed: 1.6,
        boostSpeed: 2.7,
        reloadTime: 1500, // 1.5초 (밀리초)
        reloadTimer: 0,   // 0이면 발사 가능
        color: '#2196f3'
    };
}

function createEnemy(x, y, stage) {
    const hp = 50 + (stage - 1) * 10; // 스테이지 1은 50, 스테이지마다 10씩 증가
    return {
        x,
        y,
        w: 40,
        h: 40,
        dir: 'left',
        hp,
        maxHp: hp,
        speed: 1.2,
        reloadTime: 1800,
        reloadTimer: Math.random() * 1000,
        moveTimer: 0,
        isHiding: false,
        color: '#e53935'
    };
}

// 랜덤 구조물 생성 (탱크 시작 위치는 피해서 생성)
function generateStructures() {
    stoneWalls = [];
    bushes = [];

    const safeZones = [
        { x: 40, y: canvas.height / 2 - 60, w: 120, h: 120 }, // 주인공 시작 구역
        { x: canvas.width - 160, y: 60, w: 120, h: canvas.height - 120 } // 적 시작 구역
    ];

    const isSafe = (rect) => {
        for (const z of safeZones) {
            if (rectIntersect(rect, z)) return false;
        }
        for (const w of stoneWalls) {
            if (rectIntersect(rect, w)) return false;
        }
        for (const b of bushes) {
            if (rectIntersect(rect, b)) return false;
        }
        return true;
    };

    // 돌벽 18개 랜덤 배치 (총알 10대 맞으면 부서짐)
    let attempts = 0;
    while (stoneWalls.length < 18 && attempts < 400) {
        attempts++;
        const wall = {
            x: 80 + Math.floor(Math.random() * 22) * 50,
            y: 40 + Math.floor(Math.random() * 14) * 50,
            w: 46,
            h: 46,
            hp: 10,
            maxHp: 10
        };
        if (isSafe(wall)) {
            stoneWalls.push(wall);
        }
    }

    // 풀숲 14개 랜덤 배치
    attempts = 0;
    while (bushes.length < 14 && attempts < 400) {
        attempts++;
        const bush = {
            x: 80 + Math.floor(Math.random() * 22) * 50,
            y: 40 + Math.floor(Math.random() * 14) * 50,
            w: 54,
            h: 54
        };
        if (isSafe(bush)) {
            bushes.push(bush);
        }
    }
}

function startStage(stage) {
    currentStage = stage;
    bullets = [];
    enemies = [];
    player = createPlayer();
    initGrassDetails();
    generateStructures();

    // 스테이지당 적 탱크 1대씩 증가 (1스테이지 = 1대)
    const enemyCount = stage;
    for (let i = 0; i < enemyCount; i++) {
        const ey = 100 + (i * 100) % (canvas.height - 160);
        enemies.push(createEnemy(canvas.width - 110, ey, stage));
    }

    gameState = 'playing';
    overlay.classList.add('hidden');
}

startBtn.addEventListener('click', () => {
    startBGM();
    startStage(1);
});

// 탱크 이동 처리 (돌벽 및 화면 경계 충돌 체크)
function moveTank(tank, dx, dy) {
    if (dx === 0 && dy === 0) return false;

    const nextX = Math.max(0, Math.min(canvas.width - tank.w, tank.x + dx));
    const nextY = Math.max(0, Math.min(canvas.height - tank.h, tank.y + dy));

    const testRect = { x: nextX, y: nextY, w: tank.w, h: tank.h };
    for (const wall of stoneWalls) {
        if (rectIntersect(testRect, wall)) {
            return false; // 돌벽에 막힘
        }
    }

    tank.x = nextX;
    tank.y = nextY;
    return true;
}

// 총알 발사
function fireBullet(tank, owner) {
    const speed = 6.5;
    let vx = 0;
    let vy = 0;
    if (tank.dir === 'up') vy = -speed;
    else if (tank.dir === 'down') vy = speed;
    else if (tank.dir === 'left') vx = -speed;
    else if (tank.dir === 'right') vx = speed;

    bullets.push({
        x: tank.x + tank.w / 2 - 5,
        y: tank.y + tank.h / 2 - 5,
        w: 10,
        h: 10,
        vx,
        vy,
        damage: 10,
        owner // 'player' 또는 'enemy'
    });

    tank.reloadTimer = tank.reloadTime;
    playShootSound();
}

function updatePlayer(dt) {
    let dx = 0;
    let dy = 0;

    // 4방향 이동 (방향키 + WASD)
    if (keys['ArrowUp'] || keys['KeyW']) {
        dy = -1;
        player.dir = 'up';
    } else if (keys['ArrowDown'] || keys['KeyS']) {
        dy = 1;
        player.dir = 'down';
    } else if (keys['ArrowLeft'] || keys['KeyA']) {
        dx = -1;
        player.dir = 'left';
    } else if (keys['ArrowRight'] || keys['KeyD']) {
        dx = 1;
        player.dir = 'right';
    }

    const isMoving = dx !== 0 || dy !== 0;
    const isCtrlPressed = keys['ControlLeft'] || keys['ControlRight'];

    // Ctrl을 누르고 이동하면 MP를 사용해 속도 증가
    let currentSpeed = player.baseSpeed;
    if (isMoving && isCtrlPressed && player.mp > 0) {
        currentSpeed = player.boostSpeed;
        player.mp = Math.max(0, player.mp - 35 * (dt / 1000));
    } else {
        // 부스터를 쓰지 않을 때 MP 서서히 회복
        player.mp = Math.min(player.maxMp, player.mp + 15 * (dt / 1000));
    }

    moveTank(player, dx * currentSpeed, dy * currentSpeed);

    // 가만히 멈춰있으면 체력(HP) 서서히 회복 (회복량 줄임)
    if (!isMoving && player.hp < player.maxHp) {
        player.hp = Math.min(player.maxHp, player.hp + 3 * (dt / 1000));
    }

    // 움직일 때 엔진 효과음 재생
    if (isMoving) {
        playMoveSound(dt);
    }

    // 재장전 타이머 감소
    if (player.reloadTimer > 0) {
        player.reloadTimer = Math.max(0, player.reloadTimer - dt);
    }

    // 스페이스바로 총알 발사
    if (keys['Space'] && player.reloadTimer === 0) {
        fireBullet(player, 'player');
    }
}

// 가장 가까운 목표물(풀숲 또는 돌벽) 찾기
function findNearestTarget(tank, list) {
    let nearest = null;
    let minDist = Infinity;
    for (const item of list) {
        const dx = (item.x + item.w / 2) - (tank.x + tank.w / 2);
        const dy = (item.y + item.h / 2) - (tank.y + tank.h / 2);
        const dist = dx * dx + dy * dy;
        if (dist < minDist) {
            minDist = dist;
            nearest = item;
        }
    }
    return nearest;
}

function updateEnemies(dt) {
    for (const enemy of enemies) {
        // 체력이 40% 이하로 떨어지면 숨기 모드, 80% 이상 회복되면 다시 싸우기
        if (enemy.hp <= enemy.maxHp * 0.4) {
            enemy.isHiding = true;
        } else if (enemy.hp >= enemy.maxHp * 0.8) {
            enemy.isHiding = false;
        }

        if (enemy.isHiding) {
            // 이미 풀숲 안에 있으면 멈춰서 체력 회복! (회복량 줄임)
            if (isInBush(enemy)) {
                enemy.hp = Math.min(enemy.maxHp, enemy.hp + 2.5 * (dt / 1000));
                continue;
            }

            // 가장 가까운 풀숲 찾기 (풀숲이 없으면 돌벽 뒤로 숨기)
            let target = findNearestTarget(enemy, bushes);
            let targetX, targetY;

            if (target) {
                targetX = target.x + target.w / 2;
                targetY = target.y + target.h / 2;
            } else if (stoneWalls.length > 0) {
                target = findNearestTarget(enemy, stoneWalls);
                // 플레이어 반대편 돌벽 뒤로 위치 잡기
                const awayX = target.x > player.x ? target.x + target.w + 25 : target.x - 25;
                targetX = Math.max(20, Math.min(canvas.width - 20, awayX));
                targetY = target.y + target.h / 2;
            }

            if (target) {
                const diffX = targetX - (enemy.x + enemy.w / 2);
                const diffY = targetY - (enemy.y + enemy.h / 2);
                let dx = 0;
                let dy = 0;

                if (Math.abs(diffX) > 6) {
                    dx = diffX > 0 ? enemy.speed : -enemy.speed;
                    enemy.dir = diffX > 0 ? 'right' : 'left';
                } else if (Math.abs(diffY) > 6) {
                    dy = diffY > 0 ? enemy.speed : -enemy.speed;
                    enemy.dir = diffY > 0 ? 'down' : 'up';
                }

                const moved = moveTank(enemy, dx, dy);
                if (!moved && Math.abs(diffY) > 6) {
                    // 가로로 막히면 세로로 우회
                    dy = diffY > 0 ? enemy.speed : -enemy.speed;
                    enemy.dir = diffY > 0 ? 'down' : 'up';
                    moveTank(enemy, 0, dy);
                }
                continue;
            }
        }

        // 일반 전투 행동: 플레이어 근처로 다가와서 공격하기
        const diffX = (player.x + player.w / 2) - (enemy.x + enemy.w / 2);
        const diffY = (player.y + player.h / 2) - (enemy.y + enemy.h / 2);
        const dist = Math.hypot(diffX, diffY);

        let dx = 0;
        let dy = 0;

        if (dist > 220) {
            // 플레이어와 멀면 플레이어 쪽으로 다가오기
            if (Math.abs(diffX) > Math.abs(diffY)) {
                dx = diffX > 0 ? enemy.speed : -enemy.speed;
                enemy.dir = diffX > 0 ? 'right' : 'left';
            } else {
                dy = diffY > 0 ? enemy.speed : -enemy.speed;
                enemy.dir = diffY > 0 ? 'down' : 'up';
            }

            const moved = moveTank(enemy, dx, dy);
            if (!moved) {
                // 돌벽에 막히면 다른 축으로 우회해서 다가오기
                if (dx !== 0) {
                    dy = diffY >= 0 ? enemy.speed : -enemy.speed;
                    enemy.dir = diffY >= 0 ? 'down' : 'up';
                    moveTank(enemy, 0, dy);
                } else {
                    dx = diffX >= 0 ? enemy.speed : -enemy.speed;
                    enemy.dir = diffX >= 0 ? 'right' : 'left';
                    moveTank(enemy, dx, 0);
                }
            }
        } else {
            // 플레이어 근처에 오면 살짝씩 움직이며 공격 위치 잡기
            enemy.moveTimer -= dt;
            if (enemy.moveTimer <= 0) {
                const dirs = ['up', 'down', 'left', 'right'];
                enemy.dir = dirs[Math.floor(Math.random() * dirs.length)];
                enemy.moveTimer = 600 + Math.random() * 800;
            }
            if (enemy.dir === 'up') dy = -enemy.speed * 0.7;
            else if (enemy.dir === 'down') dy = enemy.speed * 0.7;
            else if (enemy.dir === 'left') dx = -enemy.speed * 0.7;
            else if (enemy.dir === 'right') dx = enemy.speed * 0.7;

            if (!moveTank(enemy, dx, dy)) {
                enemy.moveTimer = 0;
            }
        }

        // 적 탱크 재장전 및 발사 (플레이어 방향으로 조준해서 쏘기)
        if (enemy.reloadTimer > 0) {
            enemy.reloadTimer = Math.max(0, enemy.reloadTimer - dt);
        } else {
            if (Math.abs(diffX) > Math.abs(diffY)) {
                enemy.dir = diffX > 0 ? 'right' : 'left';
            } else {
                enemy.dir = diffY > 0 ? 'down' : 'up';
            }
            fireBullet(enemy, 'enemy');
        }
    }
}

function updateBullets() {
    for (let i = bullets.length - 1; i >= 0; i--) {
        const b = bullets[i];
        b.x += b.vx;
        b.y += b.vy;

        // 화면 밖으로 나가면 제거
        if (b.x < 0 || b.x > canvas.width || b.y < 0 || b.y > canvas.height) {
            bullets.splice(i, 1);
            continue;
        }

        // 돌벽 충돌 (총알을 막아주고, 10대 맞으면 부서짐)
        let hitWall = false;
        for (let wIdx = stoneWalls.length - 1; wIdx >= 0; wIdx--) {
            const wall = stoneWalls[wIdx];
            if (rectIntersect(b, wall)) {
                wall.hp -= 1;
                if (wall.hp <= 0) {
                    stoneWalls.splice(wIdx, 1);
                }
                hitWall = true;
                break;
            }
        }
        if (hitWall) {
            playHitSound();
            bullets.splice(i, 1);
            continue;
        }

        // 적 탱크 피격
        if (b.owner === 'player') {
            let hitEnemy = false;
            for (let eIdx = enemies.length - 1; eIdx >= 0; eIdx--) {
                const enemy = enemies[eIdx];
                if (rectIntersect(b, enemy)) {
                    enemy.hp -= b.damage;
                    if (enemy.hp <= 0) {
                        enemies.splice(eIdx, 1);
                    }
                    hitEnemy = true;
                    break;
                }
            }
            if (hitEnemy) {
                playHitSound();
                bullets.splice(i, 1);
                continue;
            }
        }

        // 주인공 탱크 피격
        if (b.owner === 'enemy' && rectIntersect(b, player)) {
            player.hp = Math.max(0, player.hp - b.damage);
            playHitSound();
            bullets.splice(i, 1);
        }
    }
}

function checkGameEnd() {
    if (player.hp <= 0) {
        gameState = 'gameover';
        overlayTitle.textContent = '게임 오버!';
        overlayDesc.textContent = '적 탱크의 공격에 당했습니다. 다시 도전해보세요!';
        startBtn.textContent = '다시 하기';
        overlay.classList.remove('hidden');
    } else if (enemies.length === 0) {
        gameState = 'clear';
        overlayTitle.textContent = `스테이지 ${currentStage} 클리어!`;
        overlayDesc.textContent = '멋져요! 초원의 적 탱크를 모두 물리쳤습니다!';
        startBtn.textContent = '1스테이지 다시 하기';
        overlay.classList.remove('hidden');
    }
}

// 탱크가 풀숲에 숨었는지 확인
function isInBush(tank) {
    for (const bush of bushes) {
        if (rectIntersect(tank, bush)) {
            return true;
        }
    }
    return false;
}

// 그리기 함수들
function drawBackground() {
    ctx.fillStyle = '#7ec850';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (const item of grassDetails) {
        if (item.type === 'grass') {
            ctx.strokeStyle = '#68b03c';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(item.x, item.y);
            ctx.lineTo(item.x - 3, item.y - 6);
            ctx.moveTo(item.x, item.y);
            ctx.lineTo(item.x + 3, item.y - 6);
            ctx.stroke();
        } else {
            ctx.fillStyle = item.color;
            ctx.beginPath();
            ctx.arc(item.x, item.y, 3, 0, Math.PI * 2);
            ctx.fill();
        }
    }
}

function drawStoneWalls() {
    for (const wall of stoneWalls) {
        ctx.fillStyle = '#78909c';
        ctx.fillRect(wall.x, wall.y, wall.w, wall.h);
        ctx.strokeStyle = '#455a64';
        ctx.lineWidth = 3;
        ctx.strokeRect(wall.x, wall.y, wall.w, wall.h);

        // 돌벽에 금이 간 정도 표시 (체력이 줄어들수록)
        if (wall.hp < wall.maxHp) {
            ctx.strokeStyle = '#263238';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(wall.x + 8, wall.y + 8);
            ctx.lineTo(wall.x + wall.w / 2, wall.y + wall.h / 2);
            if (wall.hp <= 5) {
                ctx.lineTo(wall.x + wall.w - 8, wall.y + wall.h - 10);
            }
            ctx.stroke();
        }
    }
}

function drawBushes() {
    for (const bush of bushes) {
        ctx.fillStyle = 'rgba(46, 125, 50, 0.85)';
        ctx.beginPath();
        ctx.roundRect(bush.x, bush.y, bush.w, bush.h, 12);
        ctx.fill();

        ctx.strokeStyle = '#1b5e20';
        ctx.lineWidth = 2;
        ctx.stroke();
    }
}

function drawTank(tank, isPlayer) {
    const hidden = isInBush(tank);

    ctx.save();
    ctx.translate(tank.x + tank.w / 2, tank.y + tank.h / 2);

    let angle = 0;
    if (tank.dir === 'up') angle = -Math.PI / 2;
    else if (tank.dir === 'down') angle = Math.PI / 2;
    else if (tank.dir === 'left') angle = Math.PI;
    ctx.rotate(angle);

    if (hidden) {
        // 풀숲에 들어가면 탱크가 숨겨지고 테두리 라인만 보이게 함
        ctx.strokeStyle = isPlayer ? 'rgba(255, 255, 255, 0.85)' : 'rgba(255, 138, 128, 0.85)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-tank.w / 2, -tank.h / 2, tank.w, tank.h);
        ctx.strokeRect(0, -4, tank.w / 2 + 6, 8); // 포신 라인
    } else {
        // 일반 탱크 몸체
        ctx.fillStyle = tank.color;
        ctx.fillRect(-tank.w / 2, -tank.h / 2, tank.w, tank.h);
        ctx.strokeStyle = '#111';
        ctx.lineWidth = 2;
        ctx.strokeRect(-tank.w / 2, -tank.h / 2, tank.w, tank.h);

        // 포탑 & 포신
        ctx.fillStyle = isPlayer ? '#1565c0' : '#b71c1c';
        ctx.beginPath();
        ctx.arc(0, 0, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(0, -4, tank.w / 2 + 6, 8);
        ctx.strokeRect(0, -4, tank.w / 2 + 6, 8);
    }

    ctx.restore();

    // 탱크 위 게이지 그리기 (HP, MP, 재장전)
    const barW = 44;
    const barX = tank.x + tank.w / 2 - barW / 2;
    let barY = tank.y - 10;

    // HP 게이지
    ctx.fillStyle = '#333';
    ctx.fillRect(barX, barY, barW, 5);
    ctx.fillStyle = isPlayer ? '#4caf50' : '#ff5252';
    ctx.fillRect(barX, barY, barW * (tank.hp / tank.maxHp), 5);

    if (isPlayer) {
        // MP(스태미나) 게이지
        barY -= 7;
        ctx.fillStyle = '#333';
        ctx.fillRect(barX, barY, barW, 5);
        ctx.fillStyle = '#29b6f6';
        ctx.fillRect(barX, barY, barW * (tank.mp / tank.maxMp), 5);

        // 총알 재장전 게이지 (1.5초 대기시간)
        barY -= 7;
        ctx.fillStyle = '#333';
        ctx.fillRect(barX, barY, barW, 4);
        const reloadProgress = 1 - tank.reloadTimer / tank.reloadTime;
        ctx.fillStyle = reloadProgress >= 1 ? '#ffd54f' : '#ff9800';
        ctx.fillRect(barX, barY, barW * reloadProgress, 4);
    }
}

function drawBullets() {
    for (const b of bullets) {
        ctx.fillStyle = b.owner === 'player' ? '#ffeb3b' : '#ff5722';
        ctx.beginPath();
        ctx.arc(b.x + b.w / 2, b.y + b.h / 2, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.stroke();
    }
}

function gameLoop(timestamp) {
    const dt = timestamp - lastTime;
    lastTime = timestamp;

    if (gameState === 'playing') {
        updatePlayer(dt);
        updateEnemies(dt);
        updateBullets();
        checkGameEnd();
    }

    drawBackground();
    drawStoneWalls();
    if (player) drawTank(player, true);
    for (const enemy of enemies) {
        drawTank(enemy, false);
    }
    drawBushes(); // 풀숲을 탱크 위에 그려서 숨는 느낌을 줌
    drawBullets();

    requestAnimationFrame(gameLoop);
}

// 초기 화면 그리기 시작
initGrassDetails();
requestAnimationFrame((t) => {
    lastTime = t;
    requestAnimationFrame(gameLoop);
});
