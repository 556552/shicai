// Symbol 不能从 JSON 命令伪造，仅允许经过受限二进制上传路由传入临时文件。
export const BINARY_IMPORT_FILES = Symbol('binary-import-files')
