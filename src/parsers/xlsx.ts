import { AppError } from '../errors';

/**
 * Reserved Excel parser. Binary .xlsx files are imported and stored locally;
 * rendering will plug in here once the parser lands.
 */
export function parseXlsx(_data: ArrayBuffer): Promise<never> {
  throw new AppError('E_FORMAT_RESERVED', 'Excel 解析接口已预留，当前版本暂不支持预览，可导出原文件查看。');
}
