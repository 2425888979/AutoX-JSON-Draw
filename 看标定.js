var s = storages.create("sketch_injector_v1");
var r = s.get("rect", "");
if (!r) {
    toast("还没有标定");
} else {
    console.show();
    console.log(r);
    var a = JSON.parse(r);
    console.log("宽=" + (a.right - a.left));
    console.log("高=" + (a.bottom - a.top));
    alert("画布坐标", r);
}