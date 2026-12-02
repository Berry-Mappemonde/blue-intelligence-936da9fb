declare module "*.jsx" {
  const C: () => import("react").ReactElement;
  export default C;
}
