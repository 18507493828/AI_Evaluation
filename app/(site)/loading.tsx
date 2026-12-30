export default function Loading() {
  return (
    <div className="page-loading" aria-busy="true" aria-label="页面加载中">
      <div className="sk sk-line" style={{ width: '34%' }} />
      <div className="sk" style={{ height: 120, marginTop: 18 }} />
      <div className="sk" style={{ height: 46, marginTop: 14 }} />
      <div className="sk" style={{ height: 320, marginTop: 14 }} />
    </div>
  );
}
