// 当前 sidecar 只处理文本模型，误用图像管线时给出明确错误。
export default function sharp() {
  throw new Error('桌面检索 sidecar 未包含图像模型运行时')
}
