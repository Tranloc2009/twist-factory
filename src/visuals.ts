// Phân giải gán asset (Phase C): từ Production Manifest + Thư viện +
// Character Bible ra visual từng cảnh để đưa vào Film.
// Không tự bịa: asset không khớp ID/tên, sai danh mục, hoặc ảnh quá lớn để
// nhúng đều trở thành cảnh báo và cảnh đó quay về nền/rig mặc định.
import {fps} from './schema.ts';
import {resolveLighting, resolveParallax} from './cinematics.ts';
import type {Actor, CharacterVisual, FilmVisuals, LayerPart, SceneVisual, Story} from './schema.ts';
import type {ProductionManifest} from './manifest.ts';
import type {LibraryAsset} from './library.ts';
import type {Character} from './characters.ts';

export interface VisualContext {
  assets: Map<string, LibraryAsset>;
  assetsByName: Map<string, LibraryAsset>;
  characters: Map<string, Character>;
  /** Data URI của ảnh (ném lỗi nếu ảnh quá lớn hoặc không phải ảnh). */
  dataUriFor: (asset: LibraryAsset) => Promise<string>;
  /** URL gốc của Studio, dùng cho footage video (Remotion Video tải qua HTTP). */
  studioUrl: string;
}

/** Khung sprite đang chạy tại frame cục bộ của cảnh. */
export function spriteFrame(cols: number, rows: number, localFrame: number, frameFps: number): number {
  const total = Math.max(1, cols * rows);
  const index = Math.floor((localFrame / fps) * frameFps);
  return ((index % total) + total) % total;
}

/** Tra asset theo ID trước, rồi theo tên file (tương thích slot tên ở Phase B). */
function findAsset(ctx: VisualContext, ref: string): LibraryAsset | undefined {
  if (!ref) return undefined;
  return ctx.assets.get(ref) ?? ctx.assetsByName.get(ref.trim().toLowerCase());
}

async function imageVisual(ctx: VisualContext, asset: LibraryAsset, warnings: string[], sceneId: string): Promise<{image: string; width: number; height: number} | undefined> {
  if (!asset.width || !asset.height) {
    warnings.push('Cảnh ' + sceneId + ': asset “' + asset.name + '” không đo được kích thước nên không dùng trong cảnh được.');
    return undefined;
  }
  try {
    return {image: await ctx.dataUriFor(asset), width: asset.width, height: asset.height};
  } catch (error) {
    warnings.push('Cảnh ' + sceneId + ': ' + (error instanceof Error ? error.message : String(error)));
    return undefined;
  }
}

async function characterVisual(ctx: VisualContext, character: Character, assigned: LibraryAsset[], sceneId: string, warnings: string[]): Promise<CharacterVisual> {
  const expression = assigned.find(a => a.category === 'character-expression');
  if (character.mode === 'svg') return {mode: 'svg'};
  if (character.mode === 'png') {
    const image = assigned.find(a => a.category === 'character' || a.category === 'character-expression' || a.category === 'character-pose')
      ?? (character.frontAssetId ? ctx.assets.get(character.frontAssetId) : undefined)
      ?? (character.referenceAssetId ? ctx.assets.get(character.referenceAssetId) : undefined);
    if (!image) {
      warnings.push('Cảnh ' + sceneId + ': nhân vật “' + character.name + '” ở chế độ PNG nhưng không có ảnh nào — dùng rig SVG thay thế.');
      return {mode: 'svg'};
    }
    const visual = await imageVisual(ctx, image, warnings, sceneId);
    return visual ? {mode: 'png', ...visual} : {mode: 'svg'};
  }
  if (character.mode === 'layered') {
    const layerParts: {part: LayerPart; id: string}[] = [
      {part: 'head', id: expression?.id ?? character.layers.head ?? ''},
      {part: 'torso', id: character.layers.torso ?? ''},
      {part: 'arm-left', id: character.layers.armLeft ?? ''},
      {part: 'arm-right', id: character.layers.armRight ?? ''},
      {part: 'leg-left', id: character.layers.legLeft ?? ''},
      {part: 'leg-right', id: character.layers.legRight ?? ''},
    ];
    const layers: {part: LayerPart; image: string; width: number; height: number}[] = [];
    for (const {part, id} of layerParts) {
      const asset = id ? ctx.assets.get(id) : undefined;
      if (!asset) continue;
      const visual = await imageVisual(ctx, asset, warnings, sceneId);
      if (visual) layers.push({part, ...visual});
    }
    if (!layers.length) {
      warnings.push('Cảnh ' + sceneId + ': nhân vật “' + character.name + '” ở chế độ nhiều lớp nhưng không có lớp nào dùng được — dùng rig SVG thay thế.');
      return {mode: 'svg'};
    }
    return {mode: 'layered', layers};
  }
  if (character.mode === 'sprite') {
    const sheet = character.spriteAssetId ? ctx.assets.get(character.spriteAssetId) : undefined;
    if (!sheet) {
      warnings.push('Cảnh ' + sceneId + ': nhân vật “' + character.name + '” ở chế độ sprite nhưng thiếu sprite sheet — dùng rig SVG thay thế.');
      return {mode: 'svg'};
    }
    const visual = await imageVisual(ctx, sheet, warnings, sceneId);
    return visual ? {mode: 'sprite', ...visual, cols: character.spriteCols, rows: character.spriteRows, frameFps: character.spriteFps} : {mode: 'svg'};
  }
  // video
  const footage = character.videoAssetId ? ctx.assets.get(character.videoAssetId) : undefined;
  if (!footage) {
    warnings.push('Cảnh ' + sceneId + ': nhân vật “' + character.name + '” ở chế độ footage nhưng thiếu video — dùng rig SVG thay thế.');
    return {mode: 'svg'};
  }
  return {mode: 'video', url: ctx.studioUrl + '/api/library/file/' + footage.id};
}

async function sceneImage(ctx: VisualContext, ref: string, category: LibraryAsset['category'], sceneId: string, warnings: string[]): Promise<string | undefined> {
  const asset = findAsset(ctx, ref);
  if (!asset) {
    warnings.push('Cảnh ' + sceneId + ': không tìm thấy asset “' + ref + '” trong Thư viện — giữ nền mặc định.');
    return undefined;
  }
  if (asset.category !== category) {
    warnings.push('Cảnh ' + sceneId + ': asset “' + asset.name + '” thuộc danh mục “' + asset.category + '”, không dùng làm ' + category + ' được — giữ mặc định.');
    return undefined;
  }
  const visual = await imageVisual(ctx, asset, warnings, sceneId);
  return visual?.image;
}

/** Phân giải toàn bộ manifest thành visual từng cảnh + danh sách cảnh báo.
 *  story (nếu có) dùng để suy ánh sáng từ dữ liệu cảnh (light/beat/props);
 *  không có story thì dùng ánh sáng mặc định đêm + ghi đè trong manifest. */
export async function resolveSceneVisuals(manifest: ProductionManifest, ctx: VisualContext, story?: Story): Promise<{visuals: FilmVisuals; warnings: string[]}> {
  const visuals: FilmVisuals = {};
  const warnings: string[] = [];
  for (const scene of manifest.scenes) {
    const visual: SceneVisual = {};
    // Parallax + ánh sáng 2.5D (Phase D): luôn có giá trị, kể cả khi cảnh
    // không gán asset nào — manifest cũ không có field thì dùng mặc định.
    visual.parallax = resolveParallax(scene.parallax);
    const storyScene = story?.scenes.find(s => s.id === scene.sceneId);
    visual.lighting = resolveLighting(storyScene ?? {light: 'night', beat: 'setup', location: 'school', props: [], actors: []}, scene.lighting);
    if (scene.backgroundAsset) {
      const image = await sceneImage(ctx, scene.backgroundAsset, 'background', scene.sceneId, warnings);
      if (image) visual.background = image;
    }
    if (scene.midgroundAsset) {
      const image = await sceneImage(ctx, scene.midgroundAsset, 'midground', scene.sceneId, warnings);
      if (image) visual.midground = image;
    }
    if (scene.foregroundAsset) {
      const image = await sceneImage(ctx, scene.foregroundAsset, 'foreground', scene.sceneId, warnings);
      if (image) visual.foreground = image;
    }
    const overlays: string[] = [];
    for (const ref of scene.overlayAssets) {
      const image = await sceneImage(ctx, ref, 'overlay', scene.sceneId, warnings);
      if (image) overlays.push(image);
    }
    if (overlays.length) visual.overlays = overlays;
    const actors: Partial<Record<Actor['id'], CharacterVisual>> = {};
    for (const ref of scene.characterAssets) {
      const asset = findAsset(ctx, ref);
      if (!asset) {
        warnings.push('Cảnh ' + scene.sceneId + ': không tìm thấy asset nhân vật “' + ref + '” — giữ rig SVG mặc định.');
        continue;
      }
      if (!asset.characterId) {
        warnings.push('Cảnh ' + scene.sceneId + ': asset “' + asset.name + '” chưa gắn nhân vật nào trong Character Bible nên không biết thay cho ai — giữ rig SVG mặc định.');
        continue;
      }
      const character = ctx.characters.get(asset.characterId);
      if (!character) {
        warnings.push('Cảnh ' + scene.sceneId + ': asset “' + asset.name + '” gắn với nhân vật đã bị xóa — giữ rig SVG mặc định.');
        continue;
      }
      actors[character.basePerson] = await characterVisual(ctx, character, [asset], scene.sceneId, warnings);
    }
    if (Object.keys(actors).length) visual.actors = actors;
    if (Object.keys(visual).length) visuals[scene.sceneId] = visual;
  }
  return {visuals, warnings};
}

/** Mọi data URI ảnh trong visual — dùng để preload trước khi dựng. */
export function visualImageUrls(visuals: FilmVisuals | undefined): string[] {
  if (!visuals) return [];
  const urls = new Set<string>();
  for (const scene of Object.values(visuals)) {
    for (const key of ['background', 'midground', 'foreground'] as const) if (scene[key]) urls.add(scene[key]!);
    for (const overlay of scene.overlays ?? []) urls.add(overlay);
    for (const actor of Object.values(scene.actors ?? {})) {
      if (actor.mode === 'png' || actor.mode === 'sprite') urls.add(actor.image);
      if (actor.mode === 'layered') for (const layer of actor.layers) urls.add(layer.image);
    }
  }
  return [...urls];
}
