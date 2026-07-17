export function strictDependencyContext(context, label = '服务端命令') {
  if (!context || typeof context !== 'object') throw new Error(`${label}依赖上下文无效`)
  return new Proxy(context, {
    get(target, property, receiver) {
      if (typeof property === 'string' && (!Reflect.has(target, property) || Reflect.get(target, property, receiver) === undefined)) {
        throw new Error(`${label}依赖未注册：${property}`)
      }
      return Reflect.get(target, property, receiver)
    },
  })
}
