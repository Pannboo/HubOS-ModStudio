export const battleStates = {
  CHARACTER_IDLE: { count: 1 },
  CHARACTER_HIT: { count: 1 },
  CHARACTER_MOVE: { count: 4 },
  CHARACTER_SHOOT: { count: 4, point: 'BUSTER', pointFrames: 4 },
  BUSTER: { count: 4, point: 'ENDPOINT', pointFrames: 4 },
  CHARACTER_SWING_HAND: { count: 4, optional: true },
  CHARACTER_SWING_HILT: { count: 4, optional: true, point: 'ENDPOINT', pointFrames: 4 },
  BLADE: { count: 4, optional: true },
  SHIELD: { count: 1, optional: true },
  CHARACTER_THROW: { count: 5, optional: true, point: 'HAND', pointFrames: 2 },
};

export const overworldStates = ['IDLE', 'WALK', 'RUN'].flatMap((action) =>
  ['U', 'UR', 'R', 'DR', 'D', 'DL', 'L', 'UL'].map((direction) => action + '_' + direction),
);
export const mugStates = ['IDLE', 'TALK'];

function attributes(text) {
  return Object.fromEntries(Array.from(text.matchAll(/([\w]+)\s*=\s*"([^"]*)"/g), ([, key, value]) => [key, value]));
}

export function parseAnimation(source) {
  const states = new Map();
  const errors = [];
  let frames;
  source.split(/\r?\n/).forEach((line, index) => {
    const text = line.trim();
    if (!text || /^(?:[#!]|imagePath\b|VERSION\b)/.test(text)) return;
    const [command] = text.split(/\s|=/, 1);
    const rest = text.slice(command.length).trim();
    const attrs = attributes(rest);
    const fail = (message) => errors.push('Line ' + (index + 1) + ' · ' + message);
    if (command === 'animation' || command === 'anim') {
      const name = (attrs.state ?? (/^"/.test(rest) ? rest.match(/^"([^"]*)"/)?.[1] : rest))?.toUpperCase();
      if (!name || /^state\s*=/.test(name.toLowerCase())) {
        fail('Give this animation a state name.');
        frames = undefined;
        return;
      }
      if (states.has(name)) fail('Duplicate state ' + name + '.');
      frames = [];
      states.set(name, frames);
      return;
    }
    if (command === 'frame' || command === 'blank') {
      if (!frames) {
        fail('Add an animation state before its frames.');
        return;
      }
      const duration = attrs.duration ?? attrs.dur ?? '0';
      const validDuration = /^(?:\d+f|\d+(?:\.\d*)?|\.\d+)(?:$)/.test(duration) && Number.isFinite(Number(duration.replace(/f$/, '')));
      if (!validDuration) fail('Use a duration in seconds or game frames, such as 0.1 or 6f.');
      const frame = {
        line: index + 1,
        ticks: validDuration ? (duration.endsWith('f') ? Number(duration.slice(0, -1)) : Math.round(Number(duration) * 60)) : 0,
        blank: command === 'blank',
        flipX: attrs.flipx === '1',
        flipY: attrs.flipy === '1',
        points: new Map(),
      };
      for (const key of ['x', 'y', 'w', 'h', 'originx', 'originy']) {
        frame[key] = Number(attrs[key] ?? 0);
        if (!Number.isFinite(frame[key])) fail('Invalid ' + key + ' value.');
      }
      frames.push(frame);
      return;
    }
    if (command === 'point') {
      const frame = frames?.at(-1);
      const name = attrs.label ?? rest.match(/^"([^"]+)"/)?.[1];
      const x = Number(attrs.x ?? 0);
      const y = Number(attrs.y ?? 0);
      if (!frame || !name || !Number.isFinite(x) || !Number.isFinite(y)) {
        fail('Points need a frame, a label and numeric coordinates.');
      } else {
        frame.points.set(name.toUpperCase(), { x, y });
      }
      return;
    }
    fail('Unknown animation command ' + command + '.');
  });
  if (!states.size) errors.push('Add at least one animation state.');
  for (const [name, stateFrames] of states) {
    if (!stateFrames.length) errors.push(name + ' has no frames.');
  }
  return { states, errors };
}

function writeFrame(frame, ticks) {
  if (frame.blank) return 'blank duration="' + ticks + 'f"';
  const keys = ['x', 'y', 'w', 'h', 'originx', 'originy'];
  return 'frame ' + keys.map((key) => key + '="' + frame[key] + '"').join(' ') +
    ' flipx="' + Number(Boolean(frame.flipX)) + '" flipy="' + Number(Boolean(frame.flipY)) +
    '" duration="' + ticks + 'f"';
}

export function writeAnimation(states) {
  return [...states].map(([name, frames]) => {
    const lines = ['animation state="' + name + '"'];
    for (const frame of frames) {
      lines.push(writeFrame(frame, frame.ticks));
      for (const [point, { x, y }] of frame.points) lines.push('point label="' + point + '" x="' + x + '" y="' + y + '"');
    }
    return lines.join('\n');
  }).join('\n\n') + '\n';
}

export function animationTemplate(slot, width, height, starter = false) {
  const cell = { x: 0, y: 0, w: width, h: height, originx: Math.floor(width / 2), originy: height - 1 };
  const pose = (index) => starter ? { ...cell, x: index * 40, w: 40, h: 40, originx: 18, originy: 35 } : cell;
  if (['emotions', 'tile', 'enemy', 'background'].includes(slot)) {
    const name = slot === 'enemy' ? 'CHARACTER_IDLE' : 'DEFAULT';
    if (slot !== 'enemy') { cell.originx = 0; cell.originy = 0; }
    return 'animation state="' + name + '"\n' + writeFrame(cell, 8) + '\n';
  }
  if (slot === 'overworld') {
    return overworldStates.map((state) => 'animation state="' + state + '"\n' + writeFrame(cell, 8)).join('\n\n') + '\n';
  }
  if (slot === 'mug') {
    cell.originx = 0;
    cell.originy = 0;
    return mugStates.map((state) => 'animation state="' + state + '"\n' + writeFrame(cell, 8)).join('\n\n') + '\n';
  }
  const poses = {
    CHARACTER_IDLE: [0, 1],
    CHARACTER_HIT: [2],
    CHARACTER_MOVE: [0, 1, 3, 4],
    CHARACTER_SHOOT: [0, 5, 5, 0],
    CHARACTER_SWING_HAND: [0, 3, 5, 0],
    CHARACTER_SWING_HILT: [0, 3, 5, 0],
    CHARACTER_THROW: [0, 3, 5, 1, 0],
  };
  return Object.entries(battleStates).filter(([key]) => !['BLADE', 'SHIELD'].includes(key)).map(([name, spec]) => {
    const frames = poses[name] ?? Array(spec.count).fill(0);
    const content = frames.map((index, i) => {
      let frame = pose(index);
      if (name === 'BUSTER') {
        // A one-pixel transparent cell in the starter sheet, or an empty frame for a single pose.
        frame = starter ? { ...cell, x: 239, w: 1, h: 1, originx: 0, originy: 0 } : { blank: true };
      }
      const pointX = name === 'BUSTER' ? (starter ? 0 : 5) : Math.round(frame.w * 0.76);
      const pointY = name === 'BUSTER' ? 0 : Math.round(frame.h * 0.43);
      const point = spec.point && i < spec.pointFrames
        ? '\npoint label="' + spec.point + '" x="' + pointX + '" y="' + pointY + '"' : '';
      return writeFrame(frame, name === 'CHARACTER_HIT' ? 16 : 8) + point;
    });
    return 'animation state="' + name + '"\n' + content.join('\n');
  }).join('\n\n') + '\n';
}

// A single-pose template is legal in HubOS but it never animates or turns.
// Compare the rectangles and transforms, even across a save / ZIP round trip.
export function singleOverworldPose(parsed) {
  const first = parsed.states.get('IDLE_D')?.[0];
  if (parsed.errors.length || !first || first.blank) return false;
  const keys = ['x', 'y', 'w', 'h', 'originx', 'originy', 'flipX', 'flipY'];
  return overworldStates.every(name => {
    const frames = parsed.states.get(name);
    return frames?.length && frames.every(frame => !frame.blank && keys.every(key => frame[key] === first[key]));
  });
}

export const stillWarning = 'All 24 overworld states use one picture. Your Navi will slide without turning or taking steps.';

export function animationIssues(slot, parsed, width, height) {
  const errors = [...parsed.errors];
  const warnings = [];
  for (const [name, frames] of parsed.states) {
    for (const frame of frames) {
      if (frame.blank) continue;
      const right = frame.x + frame.w;
      const bottom = frame.y + frame.h;
      const label = name + ' · line ' + frame.line;
      if (frame.w <= 0 || frame.h <= 0) {
        errors.push(label + ' needs a positive width and height. Use blank for an empty frame.');
      } else if (frame.x >= width || frame.y >= height || right <= 0 || bottom <= 0) {
        errors.push(label + ' falls outside the PNG.');
      } else if (frame.x < 0 || frame.y < 0 || right > width || bottom > height) {
        warnings.push(label + ' extends past the PNG edge.');
      }
    }
  }
  if (slot === 'battle') {
    for (const [name, spec] of Object.entries(battleStates)) {
      const frames = parsed.states.get(name);
      if (!frames?.length && spec.optional) continue;
      if ((frames?.length ?? 0) < spec.count) errors.push(name + ' needs at least ' + spec.count + ' frame(s).');
      if (spec.point && frames?.slice(0, spec.pointFrames).some((frame) => !frame.points.has(spec.point))) {
        const message = name + ' needs a ' + spec.point + ' point on its first ' + spec.pointFrames + ' frame(s).';
        (spec.optional ? warnings : errors).push(message);
      }
    }
  } else {
    const expected = { overworld: overworldStates, mug: mugStates, enemy: ['CHARACTER_IDLE'], emotions: ['DEFAULT'], tile: ['DEFAULT'], background: ['DEFAULT'] }[slot] ?? [];
    for (const name of expected) {
      if (!parsed.states.get(name)?.length) errors.push('Missing animation state ' + name + '.');
    }
  }
  if (slot === 'overworld' && singleOverworldPose(parsed)) warnings.push(stillWarning);
  return { errors, warnings };
}
