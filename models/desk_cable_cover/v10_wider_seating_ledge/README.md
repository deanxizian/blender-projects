# 桌面理线槽盖板 V10

外框和两块可单独提起的盖板组成一套。成品外框为 446 × 86 × 11.2 mm，插入桌面的包边为 430 × 70 mm，下包 8 mm。普通承托台阶向内伸出 5 mm，两处出线口下方为 1 mm，台阶厚 2.5 mm。材料方案为 JLC Black 树脂，实物试装和厂方复审待完成。

| 用途 | 文件 |
| --- | --- |
| 检查合盖、开盖和承托结构 | [五场景 Blender 工程](Desk_Cable_Cover_Frame_V10.blend) |
| 打印 | [JLC_Print_V10.zip](JLC_Print_V10.zip)，含三件 STL、尺寸图、打印说明、复审说明和校验清单。单位 mm，按 100% 比例各打印一件。 |
| CAD 编辑 | [装配 STEP](cad/Desk_Cover_Assembly_V10.step) |
| 调整尺寸并重建 | [尺寸参数](parameters.json) · [参数化建模脚本](build_model.py) |

在具备 CadQuery 2.8、NumPy、trimesh 和 PyMeshLab 的 Python 环境中运行 `python build_model.py` 可重新生成单件 STEP、STL、装配 STEP 和几何检查记录。输入尺寸的单位为 mm。
