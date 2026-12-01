// Character Bible (Phase C) — hồ sơ nhân vật dùng chung nhiều tập.
// Mỗi nhân vật gắn với một rig SVG gốc (people trong schema) để giữ nhận
// diện, cộng thêm ảnh tham chiếu/biểu cảm/tư thế, chế độ hoạt ảnh và hồ sơ
// giọng. Lưu trong data/library/characters.json (data/ đã gitignore).
// Lưu ý: hồ sơ giọng ở đây để Phase F (audio) dùng giọng Edge riêng cho
// từng nhân vật; ở Phase C render vẫn dùng giọng theo story.voice.
import {join} from 'node:path';
import {z} from 'zod';
import {dataDir, loadJson, saveJson} from './io.ts';
import {castLibrary} from './assets.ts';
import {emotions, people, profiles} from './schema.ts';
import {getAsset, libraryDir} from './library.ts';
import type {LibraryAsset} from './library.ts';

const charactersFile = join(libraryDir, 'characters.json');

export const characterModes = ['svg', 'png', 'layered', 'sprite', 'video'] as const;
export type CharacterMode = typeof characterModes[number];
export type EmotionKey = typeof emotions[number];

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const assetRef = z.uuid();

export const characterSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(60),
  basePerson: z.enum(people),
  description: z.string().max(200).default(''),
  hair: z.string().max(60).default(''),
  clothing: z.string().max(60).default(''),
  palette: z.array(hexColor).max(8).default([]),
  bodyProportions: z.object({
    height: z.number().min(0.7).max(1.4).default(1),
    width: z.number().min(0.7).max(1.4).default(1),
    head: z.number().min(0.7).max(1.4).default(1),
  }).default({height: 1, width: 1, head: 1}),
  voiceProfile: z.object({
    profile: z.enum(profiles).default('narrator'),
    edgeVoice: z.string().regex(/^vi-VN-[A-Za-z]+Neural$/).default('vi-VN-NamMinhNeural'),
  }).default({profile: 'narrator', edgeVoice: 'vi-VN-NamMinhNeural'}),
  mode: z.enum(characterModes).default('svg'),
  referenceAssetId: assetRef.optional(),
  frontAssetId: assetRef.optional(),
  sideAssetId: assetRef.optional(),
  spriteAssetId: assetRef.optional(),
  spriteCols: z.number().int().min(1).max(16).default(4),
  spriteRows: z.number().int().min(1).max(16).default(1),
  spriteFps: z.number().int().min(1).max(24).default(8),
  videoAssetId: assetRef.optional(),
  layers: z.object({
    head: assetRef.optional(), torso: assetRef.optional(),
    armLeft: assetRef.optional(), armRight: assetRef.optional(),
    legLeft: assetRef.optional(), legRight: assetRef.optional(),
  }).default({}),
  expressions: z.partialRecord(z.enum(emotions), assetRef).default({}),
  poses: z.record(z.string().min(1).max(40), assetRef).default({}),
  builtin: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Character = z.infer<typeof characterSchema>;

const edgeVoiceForProfile = (profile: 'narrator' | 'bright' | 'low'): string =>
  profile === 'bright' ? 'vi-VN-HoaiMyNeural' : 'vi-VN-NamMinhNeural';

/** 6 nhân vật gốc của Studio — dùng rig SVG sẵn có, giữ đúng tên/giọng cũ. */
function builtinCharacters(): Character[] {
  const now = new Date().toISOString();
  return (Object.keys(castLibrary) as (keyof typeof castLibrary)[]).map(person => {
    const base = castLibrary[person];
    return characterSchema.parse({
      id: 'builtin-' + person, name: base.name, basePerson: person,
      hair: base.hair, clothing: '', palette: [base.clothing, base.trim, base.skin, base.hairColor],
      bodyProportions: {height: base.height, width: base.width, head: 1},
      voiceProfile: {profile: base.voice, edgeVoice: edgeVoiceForProfile(base.voice)},
      mode: 'svg', builtin: true, createdAt: now, updatedAt: now,
    });
  });
}

export async function listCharacters(): Promise<Character[]> {
  const raw = await loadJson<unknown[] | null>(charactersFile, null).catch(() => null);
  if (raw === null) {
    const seeded = builtinCharacters();
    await saveJson(charactersFile, seeded);
    return seeded;
  }
  const list: Character[] = [];
  for (const item of raw) {
    const parsed = characterSchema.safeParse(item);
    if (parsed.success) list.push(parsed.data);
  }
  return list;
}

async function saveCharacters(list: Character[]): Promise<void> {
  await saveJson(charactersFile, list);
}

export async function getCharacter(id: string): Promise<Character> {
  const found = (await listCharacters()).find(c => c.id === id);
  if (!found) throw Error('Không tìm thấy nhân vật.');
  return found;
}

const imageCategories = ['character', 'character-expression', 'character-pose', 'background', 'midground', 'foreground', 'prop', 'overlay'] as const;
type ImageCategory = typeof imageCategories[number];

/** Kiểm tra asset tham chiếu: phải tồn tại và đúng nhóm loại file. */
async function checkAssetRef(assetId: string | undefined, allowed: readonly string[], role: string, checkAsset: (id: string) => Promise<LibraryAsset>): Promise<void> {
  if (!assetId) return;
  const asset = await checkAsset(assetId).catch(() => { throw Error(`Asset cho “${role}” không tồn tại (mã ${assetId}).`); });
  if (!allowed.includes(asset.category)) {
    throw Error(`Asset “${asset.name}” thuộc danh mục “${asset.category}”, không dùng được cho “${role}”.`);
  }
}

export interface CharacterInput {
  name: string;
  basePerson: Character['basePerson'];
  description?: string;
  hair?: string;
  clothing?: string;
  palette?: string[];
  bodyProportions?: Partial<Character['bodyProportions']>;
  voiceProfile?: Partial<Character['voiceProfile']>;
  mode?: CharacterMode;
  referenceAssetId?: string;
  frontAssetId?: string;
  sideAssetId?: string;
  spriteAssetId?: string;
  spriteCols?: number;
  spriteRows?: number;
  spriteFps?: number;
  videoAssetId?: string;
  layers?: Partial<Character['layers']>;
  expressions?: Partial<Record<EmotionKey, string>>;
  poses?: Record<string, string>;
}

async function validateRefs(input: CharacterInput, checkAsset: (id: string) => Promise<LibraryAsset>): Promise<void> {
  const images: ImageCategory[] = ['character', 'character-expression', 'character-pose'];
  await checkAssetRef(input.referenceAssetId, images, 'ảnh tham chiếu', checkAsset);
  await checkAssetRef(input.frontAssetId, images, 'ảnh mặt trước', checkAsset);
  await checkAssetRef(input.sideAssetId, images, 'ảnh mặt bên', checkAsset);
  await checkAssetRef(input.spriteAssetId, images, 'sprite sheet', checkAsset);
  await checkAssetRef(input.videoAssetId, ['video'], 'footage nhân vật', checkAsset);
  for (const [part, id] of Object.entries(input.layers ?? {})) await checkAssetRef(id, images, 'lớp ' + part, checkAsset);
  for (const [emotion, id] of Object.entries(input.expressions ?? {})) await checkAssetRef(id, ['character-expression', 'character'], 'biểu cảm ' + emotion, checkAsset);
  for (const [pose, id] of Object.entries(input.poses ?? {})) await checkAssetRef(id, ['character-pose', 'character'], 'tư thế ' + pose, checkAsset);
  if (input.mode === 'sprite' && !input.spriteAssetId) throw Error('Chế độ sprite sheet cần chọn một ảnh sprite sheet.');
  if (input.mode === 'video' && !input.videoAssetId) throw Error('Chế độ footage cần chọn một video nhân vật.');
  if (input.mode === 'layered' && !Object.values(input.layers ?? {}).some(Boolean)) throw Error('Chế độ nhiều lớp cần ít nhất một lớp body-part (đầu/thân/tay/chân).');
  if (input.mode === 'png' && !input.frontAssetId && !input.referenceAssetId) throw Error('Chế độ PNG cắt nền cần ảnh mặt trước hoặc ảnh tham chiếu.');
}

export async function createCharacter(input: CharacterInput, checkAsset: (id: string) => Promise<LibraryAsset> = getAsset): Promise<Character> {
  await validateRefs(input, checkAsset);
  const now = new Date().toISOString();
  const list = await listCharacters();
  const id = 'char-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  const character = characterSchema.parse({
    id, name: input.name, basePerson: input.basePerson,
    description: input.description ?? '', hair: input.hair ?? '', clothing: input.clothing ?? '',
    palette: input.palette ?? [],
    bodyProportions: {...{height: 1, width: 1, head: 1}, ...(input.bodyProportions ?? {})},
    voiceProfile: {...{profile: 'narrator' as const, edgeVoice: 'vi-VN-NamMinhNeural'}, ...(input.voiceProfile ?? {})},
    mode: input.mode ?? 'svg',
    ...(input.referenceAssetId ? {referenceAssetId: input.referenceAssetId} : {}),
    ...(input.frontAssetId ? {frontAssetId: input.frontAssetId} : {}),
    ...(input.sideAssetId ? {sideAssetId: input.sideAssetId} : {}),
    ...(input.spriteAssetId ? {spriteAssetId: input.spriteAssetId} : {}),
    spriteCols: input.spriteCols ?? 4, spriteRows: input.spriteRows ?? 1, spriteFps: input.spriteFps ?? 8,
    ...(input.videoAssetId ? {videoAssetId: input.videoAssetId} : {}),
    layers: input.layers ?? {}, expressions: input.expressions ?? {}, poses: input.poses ?? {},
    builtin: false, createdAt: now, updatedAt: now,
  });
  list.push(character);
  await saveCharacters(list);
  return character;
}

export async function updateCharacter(id: string, patch: Partial<CharacterInput>, checkAsset: (id: string) => Promise<LibraryAsset> = getAsset): Promise<Character> {
  const list = await listCharacters();
  const index = list.findIndex(c => c.id === id);
  if (index < 0) throw Error('Không tìm thấy nhân vật.');
  const current = list[index];
  if (current.builtin && patch.basePerson && patch.basePerson !== current.basePerson) {
    throw Error('Nhân vật gốc của Studio không đổi được rig SVG. Hãy tạo nhân vật mới nếu muốn rig khác.');
  }
  const merged: CharacterInput = {
    name: patch.name ?? current.name, basePerson: patch.basePerson ?? current.basePerson,
    description: patch.description ?? current.description, hair: patch.hair ?? current.hair,
    clothing: patch.clothing ?? current.clothing, palette: patch.palette ?? current.palette,
    bodyProportions: {...current.bodyProportions, ...(patch.bodyProportions ?? {})},
    voiceProfile: {...current.voiceProfile, ...(patch.voiceProfile ?? {})},
    mode: patch.mode ?? current.mode,
    referenceAssetId: patch.referenceAssetId ?? current.referenceAssetId,
    frontAssetId: patch.frontAssetId ?? current.frontAssetId,
    sideAssetId: patch.sideAssetId ?? current.sideAssetId,
    spriteAssetId: patch.spriteAssetId ?? current.spriteAssetId,
    spriteCols: patch.spriteCols ?? current.spriteCols, spriteRows: patch.spriteRows ?? current.spriteRows,
    spriteFps: patch.spriteFps ?? current.spriteFps,
    videoAssetId: patch.videoAssetId ?? current.videoAssetId,
    layers: {...current.layers, ...(patch.layers ?? {})},
    expressions: {...current.expressions, ...(patch.expressions ?? {})},
    poses: {...current.poses, ...(patch.poses ?? {})},
  };
  await validateRefs(merged, checkAsset);
  const updated = characterSchema.parse({...current, ...merged, id: current.id, builtin: current.builtin, createdAt: current.createdAt, updatedAt: new Date().toISOString()});
  list[index] = updated;
  await saveCharacters(list);
  return updated;
}

export async function deleteCharacter(id: string): Promise<void> {
  const list = await listCharacters();
  const found = list.find(c => c.id === id);
  if (!found) throw Error('Không tìm thấy nhân vật.');
  if (found.builtin) throw Error('Nhân vật gốc của Studio không xóa được.');
  await saveCharacters(list.filter(c => c.id !== id));
}

/**
 * Giọng Edge riêng từng nhân vật (Phase F): map từ mã rig (people) sang
 * tên giọng Edge trong Character Bible. Nhân vật tự tạo thắng nhân vật
 * gốc khi cùng rig. Không có nhân vật thì map rỗng — dùng giọng theo kịch bản.
 */
export function characterVoiceMap(characters: Character[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const character of characters) {
    if (!character.voiceProfile?.edgeVoice) continue;
    if (character.builtin && map.has(character.basePerson)) continue;
    map.set(character.basePerson, character.voiceProfile.edgeVoice);
  }
  return map;
}
