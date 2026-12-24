/** The stone of the mark, swinging as it does under the arc: something is under way. */
export function Stone({ size = 12 }: { size?: number }) {
  return (
    <svg className="fairuz-stone" width={size} height={size} viewBox="0 0 12 12" aria-hidden>
      <polygon points="5.06,3.28 9.3,5.93 6.65,10.17 2.41,7.52" />
    </svg>
  );
}
