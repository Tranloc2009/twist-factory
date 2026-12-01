// External Writer Toolkit — mọi template đều sinh local từ schema thật
// (enum, giới hạn trong src/schema.ts). Không gọi API nào. Người dùng copy
// sang AI ngoài (AI Studio, ChatGPT...) để viết kịch bản rồi nhập lại.
import {z} from 'zod';
import {actions,emotions,locations,moves,people,profiles,props,shots,sounds,storySchema,styles,subtitleStyles,themes} from './schema.ts';
import {promptTemplate} from './story.ts';

export interface ToolkitItem {id: string; label: string; hint: string; text: string}

const enumList = (label: string, values: readonly string[]) => `${label}: ${values.join(', ')}`;

export function screenplayPrompt(): string {
  return 'Viết một phim ngắn nguyên bản, lời kể tự nhiên, tiếng Việt. Trả về duy nhất một object JSON theo schema bên dưới. ' +
    'Bắt đầu bằng hook dưới 3 giây, có mục tiêu và bí ẩn rõ ràng. Ít nhất hai cú twist liên quan nhân quả, chỉ ra ID cảnh cài manh mối trước mỗi twist. ' +
    'Không dùng giấc mơ để giải thích kết thúc. Nhân vật nhất quán cả phim. Mỗi cảnh chỉ một câu kể ngắn.\n\n' +
    enumList('Thể loại', themes) + '\n' +
    enumList('Bối cảnh', locations) + '\n' +
    enumList('Nhân vật', people) + '\n' +
    enumList('Góc máy', shots) + '\n' +
    enumList('Chuyển động máy', moves) + '\n' +
    enumList('Hành động', actions) + '\n' +
    enumList('Biểu cảm', emotions) + '\n' +
    enumList('Đạo cụ', props) + '\n' +
    enumList('Âm thanh', sounds) + '\n' +
    enumList('Phong cách', styles) + '\n' +
    enumList('Kiểu phụ đề', subtitleStyles) + '\n' +
    enumList('Giọng kể', profiles) + '\n\n' +
    'Quy tắc: 2–12 cảnh, mỗi cảnh 1,5–18 giây, tối đa 3 nhân vật và 3 câu thoại mỗi cảnh, ' +
    'lời kể tối đa 440 ký tự, thoại tối đa 260 ký tự/câu. Vị trí nhân vật x trong khoảng 100–430, đạo cụ y khoảng 420–560.\n\n' +
    'JSON schema:\n' + jsonSchemaText();
}

export function storyboardPrompt(): string {
  return 'Vẽ storyboard cho phim ngắn dưới đây theo từng cảnh, dạng bảng: Cảnh | Bối cảnh | Nhân vật + hành động + biểu cảm | Góc máy + chuyển động | Đạo cụ | Ánh sáng | Ghi chú đạo diễn. ' +
    'Mỗi cảnh một hàng, mô tả hình ảnh cụ thể, nhìn thấy được (không viết lại lời thoại dài). ' +
    'Giữ nhân vật nhất quán: cùng tóc, áo, màu sắc ở mọi cảnh. Khung dọc 9:16.\n\n' +
    enumList('Bối cảnh dùng được', locations) + '\n' +
    enumList('Góc máy', shots) + '\n' +
    enumList('Chuyển động máy', moves) + '\n' +
    enumList('Hành động', actions) + '\n' +
    enumList('Biểu cảm', emotions) + '\n\n' +
    'Dán kịch bản của bạn vào sau dòng này:\n[ DÁN KỊCH BẢN VÀO ĐÂY ]';
}

export function characterDesignPrompt(): string {
  return 'Thiết kế nhân vật cho phim hoạt hình dọc 9:16, phong cách motion comic tối, nét rõ, màu phẳng. ' +
    'Cho mỗi nhân vật, mô tả đủ các mục sau để giữ nhất quán cả phim: tên, tuổi, dáng người, khuôn mặt, kiểu tóc + màu tóc, ' +
    'màu da, trang phục (áo, quần, giày, phụ kiện), bảng màu chính (3–5 mã màu), tính cách, giọng nói, ' +
    '3 biểu cảm chính (vui, sợ, bất ngờ), 2 tư thế (đứng, ngồi) và 1 vật gắn liền với nhân vật.\n\n' +
    'Nhân vật dùng được trong Studio: ' + people.join(', ') + '.\n' +
    'Trả về dạng danh sách, mỗi nhân vật một mục, không viết truyện.';
}

export function visualAssetPrompt(): string {
  return 'Tạo tài nguyên hình ảnh cho phim hoạt hình dọc 9:16 (1080×1920). Mô tả từng asset theo mẫu: ' +
    'loại (ảnh nền / nhân vật tách nền PNG trong suốt / đạo cụ / overlay ánh sáng), bối cảnh, thời gian trong ngày, ' +
    'ánh sáng, màu chủ đạo, chi tiết nhìn thấy, vùng trống để đặt nhân vật và phụ đề ở nửa dưới khung hình.\n\n' +
    'Bối cảnh dùng được: ' + locations.join(', ') + '.\n' +
    'Đạo cụ dùng được: ' + props.join(', ') + '.\n' +
    'Lưu ý: ảnh nền không có chữ, không có watermark; nhân vật tách nền phải có viền sạch, nền trong suốt hoàn toàn; ' +
    'mỗi asset một mô tả riêng, đánh số theo cảnh sẽ dùng nó.';
}

export function sceneDescriptionPrompt(): string {
  return 'Mô tả một cảnh phim hoạt hình dọc 9:16 để vẽ minh hoạ, theo mẫu sau (điền vào từng mục, ngắn gọn, cụ thể, nhìn thấy được):\n' +
    'Bối cảnh: … | Thời gian: ngày/đêm | Ánh sáng: … | Nhân vật: (tên, vị trí trái/phải, hành động, biểu cảm) | ' +
    'Đạo cụ: … | Góc máy: … | Chuyển động máy: … | Không khí: (mưa/sương/khói/bụi) | Màu chủ đạo: …\n\n' +
    enumList('Bối cảnh', locations) + '\n' +
    enumList('Góc máy', shots) + '\n' +
    enumList('Chuyển động máy', moves) + '\n' +
    enumList('Hành động', actions) + '\n' +
    enumList('Biểu cảm', emotions) + '\n\n' +
    'Chỉ mô tả hình ảnh trong MỘT cảnh, không viết thêm tình tiết mới.';
}

export function jsonSchemaText(): string {
  return JSON.stringify(z.toJSONSchema(storySchema, {io: 'input'}));
}

export function repairPrompt(brokenJson = '[ DÁN JSON LỖI VÀO ĐÂY ]', errors = '[ DÁN THÔNG BÁO LỖI CỦA STUDIO VÀO ĐÂY ]'): string {
  return 'Sửa JSON kịch bản dưới đây cho đúng schema, CHỈ sửa lỗi kỹ thuật, KHÔNG đổi nội dung truyện, nhân vật, lời thoại hay thứ tự cảnh. ' +
    'Giữ nguyên mọi cảnh và câu thoại. Nếu một trường không có trong schema thì xoá nó đi, không tự thêm trường mới.\n\n' +
    'Lỗi Studio báo:\n' + errors + '\n\nJSON cần sửa:\n' + brokenJson + '\n\n' +
    'Quy tắc schema (kiểm tra kỹ trước khi trả): 2–12 cảnh, mã cảnh chỉ dùng chữ thường/số/gạch ngang, ' +
    'mỗi cảnh 1,5–18 giây, tối đa 3 nhân vật/cảnh, 3 câu thoại/cảnh, 5 đạo cụ/cảnh. ' +
    enumList('Bối cảnh', locations) + '. ' +
    enumList('Góc máy', shots) + '. ' +
    enumList('Chuyển động', moves) + '. ' +
    'Trả về duy nhất một object JSON, không kèm chữ giải thích.';
}

export function toolkitItems(): ToolkitItem[] {
  return [
    {id: 'screenplay', label: 'Prompt viết kịch bản', hint: 'Viết phim mới đúng schema JSON', text: screenplayPrompt()},
    {id: 'storyboard', label: 'Prompt storyboard', hint: 'Bảng phân cảnh theo từng cảnh', text: storyboardPrompt()},
    {id: 'character', label: 'Prompt thiết kế nhân vật', hint: 'Giữ nhân vật nhất quán cả phim', text: characterDesignPrompt()},
    {id: 'visual-asset', label: 'Prompt tài nguyên hình ảnh', hint: 'Ảnh nền, nhân vật tách nền, đạo cụ', text: visualAssetPrompt()},
    {id: 'scene', label: 'Prompt mô tả cảnh', hint: 'Mô tả một cảnh để vẽ minh hoạ', text: sceneDescriptionPrompt()},
    {id: 'schema', label: 'JSON schema', hint: 'Schema đầy đủ để AI ngoài viết đúng', text: jsonSchemaText()},
    {id: 'repair', label: 'Prompt sửa kịch bản', hint: 'Sửa JSON lỗi mà không đổi nội dung', text: repairPrompt()},
  ];
}

export {promptTemplate};
