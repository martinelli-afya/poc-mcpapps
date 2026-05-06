// Type declarations for CSS Modules (*.module.css)
declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}
