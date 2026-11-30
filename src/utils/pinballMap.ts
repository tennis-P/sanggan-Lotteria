import Matter from 'matter-js';
import type { MapThemeId } from '../types/raffle';

export const WORLD_W = 860;
export const WORLD_H = 2720;
export const WALL_THICK = 36;
export const FINISH_Y = 2560;
export const SLOWMO_TRIGGER_DIST = 210;
/** 박진감 있는 낙하 템포를 위한 적정 최대 속도 */
export const MAX_MARBLE_SPEED = 11.2;

/** Safe interior spawn box strictly inside walls and above the horizontal starting bar */
export const SPAWN_MIN_Y = 16;
export const SPAWN_MAX_Y = 218;
export const START_BAR_Y = 236;

/** Narrow finish chute inner X bounds (48px wide — 1 ball at a time!) */
export const CHUTE_LEFT_X = WORLD_W / 2 - 24;
export const CHUTE_RIGHT_X = WORLD_W / 2 + 24;
export const CHUTE_TOP_Y = 2465;

export interface SpinnerDef {
  body: Matter.Body;
  x: number;
  y: number;
  angularSpeed: number;
  armLength: number;
  armThickness: number;
  cross: boolean;
  accent: string;
  isFinalMixer?: boolean;
}

export interface WindZoneDef {
  x: number;
  y: number;
  w: number;
  h: number;
  fx: number;
  fy: number;
  oscillateX?: number;
  label: string;
  color: string;
}

export interface BuiltPinballMap {
  staticBodies: Matter.Body[];
  gateBodies: Matter.Body[];
  spinners: SpinnerDef[];
  windZones: WindZoneDef[];
}

/**
 * 4종 테마별 핀볼 장애물 (끼임 구간 완전 제거) + 공통 상단 직선바 + 공통 좁은 결승 입구 & 상승 일자 믹서
 */
export function buildPinballMapBodies(theme: MapThemeId): BuiltPinballMap {
  const staticBodies: Matter.Body[] = [];
  const spinners: SpinnerDef[] = [];
  const windZones: WindZoneDef[] = [];

  const createSpinner = (
    x: number,
    y: number,
    armLength: number,
    armThickness: number,
    angularSpeed: number,
    cross: boolean,
    accent: string,
    isFinalMixer = false,
  ) => {
    const bladeLabel = isFinalMixer ? 'final_mixer_blade' : 'spinner_blade';
    const parts: Matter.Body[] = [
      Matter.Bodies.rectangle(x, y, armLength, armThickness, {
        restitution: isFinalMixer ? 1.15 : 0.92,
        friction: 0.01,
        label: bladeLabel,
      }),
    ];
    if (cross) {
      parts.push(
        Matter.Bodies.rectangle(x, y, armThickness, armLength, {
          restitution: 0.92,
          friction: 0.01,
          label: bladeLabel,
        }),
      );
    }
    const compound = Matter.Body.create({
      parts,
      isStatic: true,
      label: isFinalMixer ? 'final_mixer' : 'spinner',
    });
    Matter.Body.setPosition(compound, { x, y });
    staticBodies.push(compound);
    spinners.push({
      body: compound,
      x,
      y,
      angularSpeed,
      armLength,
      armThickness,
      cross,
      accent,
      isFinalMixer,
    });
  };

  /**
   * 외벽에 빈틈없이 밀착되는 경사 램프 생성 헬퍼 (뒤쪽 틈 끼임 원천 차단)
   */
  const addWallRamp = (
    side: 'left' | 'right',
    y: number,
    length: number,
    angleRad: number,
    label: 'ramp' | 'trampoline' = 'ramp',
    restitution = 0.72,
  ) => {
    const halfCos = (length / 2) * Math.cos(angleRad);
    // 바깥 끝이 외벽 안쪽(x = WALL_THICK - 18)까지 파고들도록 배치하여 틈새 0px 보장
    const cx = side === 'left' ? WALL_THICK - 18 + halfCos : WORLD_W - (WALL_THICK - 18) - halfCos;
    staticBodies.push(
      Matter.Bodies.rectangle(cx, y, length, 16, {
        isStatic: true,
        angle: side === 'left' ? angleRad : -angleRad,
        restitution,
        friction: 0.005,
        label,
      }),
    );
  };

  // 1. 공통 외벽 (좌, 우, 두꺼운 상단 천장, 하단 수집 바닥)
  const wallOpts: Matter.IChamferableBodyDefinition = {
    isStatic: true,
    restitution: 0.55,
    friction: 0.015,
    label: 'wall',
  };
  staticBodies.push(
    Matter.Bodies.rectangle(WALL_THICK / 2, WORLD_H / 2, WALL_THICK, WORLD_H + 120, wallOpts),
    Matter.Bodies.rectangle(WORLD_W - WALL_THICK / 2, WORLD_H / 2, WALL_THICK, WORLD_H + 120, wallOpts),
    Matter.Bodies.rectangle(WORLD_W / 2, -40, WORLD_W + 80, 80, wallOpts),
    Matter.Bodies.rectangle(WORLD_W / 2, WORLD_H + 30, WORLD_W + 80, 60, {
      ...wallOpts,
      label: 'bottom_catch',
    }),
  );

  // 2. 전체 맵 공통 상단 직선바 (중력으로 공들이 바 위에 차분히 안착한 뒤 낙하 시작 시 개방)
  const startBar = Matter.Bodies.rectangle(
    WORLD_W / 2,
    START_BAR_Y,
    WORLD_W - WALL_THICK * 2,
    16,
    {
      isStatic: true,
      restitution: 0.04,
      friction: 0.4,
      label: 'gate',
    },
  );
  const gateBodies = [startBar];
  staticBodies.push(startBar);

  // 3. 테마별 물리 구조물 (모든 장애물 간격 >= 58px 확보, 외벽 램프 틈새 0px, y <= 2040)
  if (theme === 'classic') {
    // 정석 핀 배열 (상단 7줄, 넉넉한 106px 간격)
    for (let row = 0; row < 7; row += 1) {
      const y = 390 + row * 82;
      const cols = row % 2 === 0 ? 7 : 6;
      const spacing = 106;
      const startX = WORLD_W / 2 - ((cols - 1) * spacing) / 2;
      for (let c = 0; c < cols; c += 1) {
        staticBodies.push(
          Matter.Bodies.circle(startX + c * spacing, y, 10, {
            isStatic: true,
            restitution: 0.84,
            friction: 0.005,
            label: 'peg',
          }),
        );
      }
    }

    // 중앙 버건디 다이아몬드 디플렉터 3개 (충분한 간격 확보)
    [
      { x: WORLD_W / 2, y: 1020, size: 48 },
      { x: 235, y: 1150, size: 44 },
      { x: WORLD_W - 235, y: 1150, size: 44 },
    ].forEach((d) => {
      staticBodies.push(
        Matter.Bodies.rectangle(d.x, d.y, d.size, d.size, {
          isStatic: true,
          angle: Math.PI / 4,
          restitution: 0.88,
          friction: 0.005,
          label: 'diamond',
        }),
      );
    });

    // 양쪽 외벽 밀착 톱니 가이드 (틈새 0px, 경사 30도)
    [1310, 1550, 1790].forEach((y) => {
      addWallRamp('left', y, 132, 0.52, 'ramp', 0.78);
      addWallRamp('right', y + 105, 132, 0.52, 'ramp', 0.78);
    });

    // 하단 중앙 핀 필드 (양쪽 가이드 끝과 85px 이상 여유 확보)
    for (let row = 0; row < 5; row += 1) {
      const y = 1365 + row * 114;
      const cols = row % 2 === 0 ? 4 : 3;
      const spacing = 132;
      const startX = WORLD_W / 2 - ((cols - 1) * spacing) / 2;
      for (let c = 0; c < cols; c += 1) {
        staticBodies.push(
          Matter.Bodies.circle(startX + c * spacing, y, 10, {
            isStatic: true,
            restitution: 0.85,
            friction: 0.005,
            label: 'peg',
          }),
        );
      }
    }

    // 하단 중앙 분할 범퍼
    staticBodies.push(
      Matter.Bodies.circle(WORLD_W / 2, 1985, 22, {
        isStatic: true,
        restitution: 0.92,
        label: 'bumper',
      }),
    );
  } else if (theme === 'bounce') {
    // 바운스 캐슬: 넓은 간격의 고탄성 대형 범퍼 & 외벽 밀착 스프링 트램펄린
    const bumperCoords = [
      { x: WORLD_W / 2, y: 425, r: 32 },
      { x: 235, y: 555, r: 28 },
      { x: WORLD_W - 235, y: 555, r: 28 },
      { x: 350, y: 730, r: 25 },
      { x: WORLD_W - 350, y: 730, r: 25 },
      { x: 185, y: 880, r: 30 },
      { x: WORLD_W - 185, y: 880, r: 30 },
      { x: WORLD_W / 2, y: 995, r: 36 },
      { x: 255, y: 1185, r: 30 },
      { x: WORLD_W - 255, y: 1185, r: 30 },
      { x: WORLD_W / 2, y: 1370, r: 28 },
      { x: 215, y: 1530, r: 30 },
      { x: WORLD_W - 215, y: 1530, r: 30 },
      { x: 355, y: 1705, r: 26 },
      { x: WORLD_W - 355, y: 1705, r: 26 },
      { x: WORLD_W / 2, y: 1895, r: 34 },
      { x: 255, y: 2020, r: 26 },
      { x: WORLD_W - 255, y: 2020, r: 26 },
    ];

    bumperCoords.forEach((b) => {
      staticBodies.push(
        Matter.Bodies.circle(b.x, b.y, b.r, {
          isStatic: true,
          restitution: 1.35,
          friction: 0.0,
          label: 'bumper',
        }),
      );
    });

    // 외벽 밀착 탄성 트램펄린 (뒤쪽 틈새 0px, 경사 31도)
    [685, 1300, 1790].forEach((y) => {
      addWallRamp('left', y, 148, 0.54, 'trampoline', 1.4);
      addWallRamp('right', y, 148, 0.54, 'trampoline', 1.4);
    });
  } else if (theme === 'wind') {
    // 윈드 터널: 부드러운 중력(0.46)에 맞춰 보정된 돌풍 & 부유 기류 (절대 갇히지 않음)
    windZones.push(
      {
        x: WALL_THICK,
        y: 420,
        w: WORLD_W - WALL_THICK * 2,
        h: 250,
        fx: 0.00018,
        fy: -0.00008,
        oscillateX: 0.00024,
        label: '교차 돌풍 구간 A',
        color: 'rgba(0, 0, 0, 0.025)',
      },
      {
        x: WALL_THICK + 95,
        y: 825,
        w: 250,
        h: 270,
        fx: 0.00014,
        fy: -0.00021,
        oscillateX: 0.00016,
        label: '부유 상승 기류 L',
        color: 'rgba(128, 0, 32, 0.045)',
      },
      {
        x: WORLD_W - WALL_THICK - 345,
        y: 1185,
        w: 250,
        h: 270,
        fx: -0.00014,
        fy: -0.00021,
        oscillateX: 0.00016,
        label: '부유 상승 기류 R',
        color: 'rgba(128, 0, 32, 0.045)',
      },
      {
        x: WALL_THICK,
        y: 1580,
        w: WORLD_W - WALL_THICK * 2,
        h: 260,
        fx: -0.00018,
        fy: -0.0001,
        oscillateX: 0.00025,
        label: '교차 돌풍 구간 B',
        color: 'rgba(0, 0, 0, 0.025)',
      },
    );

    // 넓은 간격의 매끄러운 슬림 핀 배열
    for (let row = 0; row < 9; row += 1) {
      const y = 395 + row * 176;
      const cols = row % 2 === 0 ? 5 : 4;
      const spacing = 158;
      const startX = WORLD_W / 2 - ((cols - 1) * spacing) / 2;
      for (let c = 0; c < cols; c += 1) {
        staticBodies.push(
          Matter.Bodies.circle(startX + c * spacing, y, 9, {
            isStatic: true,
            restitution: 0.78,
            friction: 0.005,
            label: 'peg',
          }),
        );
      }
    }

    // 외벽 밀착 측면 가이드 선반 (뒤쪽 틈새 0px)
    addWallRamp('left', 1020, 140, 0.52, 'ramp', 0.72);
    addWallRamp('right', 1380, 140, 0.52, 'ramp', 0.72);
    addWallRamp('left', 1920, 148, 0.5, 'ramp', 0.72);
    addWallRamp('right', 1920, 148, 0.5, 'ramp', 0.72);
  } else if (theme === 'mixer') {
    // 스핀 믹서: 프로펠러 간/벽면 간 여유 공간 확보 (끼임 원천 차단)
    // 1단 중앙 대형 십자 풍차
    createSpinner(WORLD_W / 2, 520, 250, 17, 0.026, true, '#800020');

    // 2단 쌍둥이 역회전 믹서
    createSpinner(245, 875, 210, 16, -0.036, true, '#6B0F1A');
    createSpinner(WORLD_W - 245, 875, 210, 16, 0.036, true, '#6B0F1A');

    // 3단 초대형 일자 교반기
    createSpinner(WORLD_W / 2, 1225, 380, 18, -0.024, false, '#800020');

    // 4단 쌍둥이 고속 십자 믹서 (벽면·중앙 모두 90px 이상 여유)
    createSpinner(255, 1585, 215, 16, 0.042, true, '#800020');
    createSpinner(WORLD_W - 255, 1585, 215, 16, -0.042, true, '#800020');

    // 5단 하단 대형 십자 믹서
    createSpinner(WORLD_W / 2, 1935, 235, 17, 0.032, true, '#6B0F1A');

    // 외벽 밀착 가이드 (프로펠러 사이 구간에만 배치하여 핀치 방지)
    [695, 1055, 1405, 1760].forEach((y) => {
      addWallRamp('left', y, 102, 0.56, 'ramp', 0.75);
      addWallRamp('right', y, 102, 0.56, 'ramp', 0.75);
    });
  }

  // 4. 모든 맵 공통: 매우 좁은 결승 입구(48px) V자 깔때기 + 공을 위로도 올려치는 최종 일자 믹서
  // 외벽 안쪽(x=15)부터 좁은 출구 상단(CHUTE_LEFT_X=406, y=2465)까지 틈새 0px로 연결
  const funnelAngle = 0.568; // ~32.5도 가파른 경사로 공이 멈추지 않고 중앙으로 모임
  const funnelLen = 460;
  staticBodies.push(
    Matter.Bodies.rectangle(210, 2341, funnelLen, 18, {
      isStatic: true,
      angle: funnelAngle,
      restitution: 0.65,
      friction: 0.005,
      label: 'funnel',
    }),
    Matter.Bodies.rectangle(WORLD_W - 210, 2341, funnelLen, 18, {
      isStatic: true,
      angle: -funnelAngle,
      restitution: 0.65,
      friction: 0.005,
      label: 'funnel',
    }),
    // 매우 좁은 최종 결승 통로 벽면 (내부 폭 48px -> 공 1개씩 통과)
    Matter.Bodies.rectangle(CHUTE_LEFT_X - 8, CHUTE_TOP_Y + 50, 16, 102, {
      isStatic: true,
      restitution: 0.45,
      friction: 0.005,
      label: 'chute',
    }),
    Matter.Bodies.rectangle(CHUTE_RIGHT_X + 8, CHUTE_TOP_Y + 50, 16, 102, {
      isStatic: true,
      restitution: 0.45,
      friction: 0.005,
      label: 'chute',
    }),
  );

  // 모든 공간 마지막 일자 믹서 (좁은 입구 바로 위에서 회전하며 공을 위로도 튕겨 올림)
  // 중심 (430, 2290), 길이 216 (반경 108) -> 깔때기 경사로와 ~44px 여유 확보(끼임 방지)
  createSpinner(WORLD_W / 2, 2290, 216, 18, 0.048, false, '#800020', true);

  return { staticBodies, gateBodies, spinners, windZones };
}
