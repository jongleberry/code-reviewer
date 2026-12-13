type Component = {
  // Undefined means this class inherits render. False means its own render has no loop.
  ownLoop?: boolean
  parent?: Component
}

export function reportsLoop(component: Component): boolean {
  return component.ownLoop === true
}
