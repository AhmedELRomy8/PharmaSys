"""Arabic desktop interface for the PharmaSys publisher."""

import sqlite3
import subprocess
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import issuer
from cryptography.exceptions import InvalidSignature, UnsupportedAlgorithm
from PySide6.QtCore import (
    QMimeData,
    QSettings,
    QSize,
    QStandardPaths,
    Qt,
    QThread,
    QUrl,
)
from PySide6.QtGui import QDesktopServices, QIcon, QPainter, QPixmap
from PySide6.QtSvg import QSvgRenderer
from PySide6.QtWidgets import (
    QApplication,
    QFileDialog,
    QFrame,
    QHBoxLayout,
    QLabel,
    QLineEdit,
    QPushButton,
    QStackedWidget,
    QVBoxLayout,
    QWidget,
)

ICONS = {
    "shield": "M12 2 21 6v5q0 7-9 11-9-4-9-11V6Z M8 12l3 3 5-6",
    "paste": "M8 4H5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V5a1 1 0 0 0-1-1h-3 M8 2h8v5H8z M8 12h8 M8 16h5",
    "file": "M14 2H5v20h14V7Z M14 2v6h5 M8.5 14l2.5 2.5 4.5-5",
    "folder": "M2 7V5a1 1 0 0 1 1-1h6l2 2h10a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1Z M2 10h20",
    "copy": "M9 9h12v12H9Z M5 15H3V3h12v2",
    "add": "M5 12h14 M12 5v14",
}

STYLE = """
QWidget { background: white; color: #17384d; font: 16px 'Segoe UI'; }
QLabel { background: transparent; }
QFrame#bar { border-bottom: 1px solid #dce9eb; }
QLabel#brand { font-size: 21px; font-weight: 700; }
QLabel#title { font-size: 27px; font-weight: 700; }
QLabel#muted, QLabel#path { color: #506777; font-size: 15px; }
QLabel#label { font-weight: 600; }
QLabel#count { color: #506777; font: 15px 'Consolas'; }
QLabel#ok { color: #08745c; font-weight: 600; }
QLabel#error { color: #ae303e; font-size: 15px; }
QFrame#tray { background: #f3f8f9; border-radius: 10px; }
QLineEdit { font: 15px 'Segoe UI'; padding: 0 10px; border: 1px solid #97aeb6;
            placeholder-text-color: #617888;
            border-radius: 8px; selection-background-color: #087782; selection-color: white; }
QLineEdit:focus { border: 2px solid #087f8c; padding: 0 9px; }
QPushButton { border: 1px solid #b4cccf; color: #076a75; font-weight: 600;
              padding: 0 15px; border-radius: 8px; min-height: 44px; }
QPushButton:hover { background: #e7f5f5; }
QPushButton:pressed { background: #d4eaea; }
QPushButton:focus { border: 2px solid #076a75; padding: 0 14px; }
QPushButton#primary { background: #087782; border-color: #087782; color: white;
                       min-height: 48px; font-size: 17px; }
QPushButton#primary:hover { background: #076a75; }
QPushButton#primary:pressed { background: #075662; }
QPushButton#primary:focus { border: 2px solid #17384d; }
QPushButton:disabled, QPushButton#primary:disabled { background: #e4edef; color: #526a77; border-color: #e4edef; }
"""


def symbol(name, color="#076a75", size=20):
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">'
        f'<path stroke="{color}" fill="none" stroke-width="1.8" stroke-linecap="round" '
        f'stroke-linejoin="round" d="{ICONS[name]}"/></svg>'
    )
    image = QPixmap(size * 2, size * 2)
    image.fill(Qt.transparent)
    with QPainter(image) as painter:
        QSvgRenderer(svg.encode()).render(painter)
    image.setDevicePixelRatio(2)
    return image


def label(text, style="muted"):
    widget = QLabel(text, objectName=style)
    widget.setTextFormat(Qt.PlainText)
    return widget


def button(text, callback, icon=None, primary=False):
    widget = QPushButton(text, objectName="primary" if primary else "secondary")
    widget.setCursor(Qt.PointingHandCursor)
    if icon:
        widget.setIcon(QIcon(symbol(icon, "white" if primary else "#076a75")))
        widget.setIconSize(QSize(20, 20))
    widget.clicked.connect(callback)
    return widget


class IssueJob(QThread):
    def __init__(self, device, folder):
        super().__init__()
        self.device, self.folder = device, folder
        self.output = None
        self.error = ""

    def run(self):
        try:
            self.output = issuer.issue_direct(self.device, self.folder)
        except FileNotFoundError:
            self.error = "تأكد من وجود مفتاح الناشر على حساب ويندوز الحالي ومن توفر مجلد الحفظ."
        except (InvalidSignature, subprocess.SubprocessError):
            self.error = "تعذّر التوقيع. استخدم حساب الناشر ومفتاح التوقيع الخاص بهذا الإصدار."
        except sqlite3.Error:
            self.error = "تعذّر فتح سجل التراخيص. أغلق أي نسخة أخرى من أداة الناشر وحاول مجددًا."
        except FileExistsError:
            self.error = "يوجد ملف مختلف بنفس الاسم. غيّر مجلد الحفظ للحفاظ على الملف الموجود."
        except OSError:
            self.error = "تعذّر حفظ الملف. اختر مجلدًا آخر وتأكد من وجود مساحة كافية."
        except (ValueError, TypeError, KeyError, ET.ParseError, UnsupportedAlgorithm):
            self.error = "تعذّر التحقق من بيانات الترخيص. راجع مفتاح الناشر وسجل التراخيص."


class KeyGen(QWidget):
    def __init__(self):
        super().__init__()
        self.setWindowTitle("PharmaSys KeyGen")
        self.setLayoutDirection(Qt.RightToLeft)
        self.setStyleSheet(STYLE)
        self.settings = QSettings("PharmaSys", "KeyGen")
        downloads = QStandardPaths.writableLocation(QStandardPaths.DownloadLocation)
        self.folder = Path(self.settings.value("folder", str(Path(downloads) / "PharmaSys Activations")))
        self.job = None
        layout = QVBoxLayout(self)
        layout.setContentsMargins(0, 0, 0, 0)
        layout.setSpacing(0)
        bar = QFrame(objectName="bar")
        head = QHBoxLayout(bar)
        head.setContentsMargins(32, 16, 32, 16)
        head.addWidget(QLabel(pixmap=symbol("shield")))
        head.addWidget(label("أداة الناشر", "label"))
        head.addStretch()
        head.addWidget(label("PharmaSys", "brand"))
        head.addWidget(QLabel(pixmap=self.windowIcon().pixmap(34, 34)))
        layout.addWidget(bar)
        self.pages = QStackedWidget()
        layout.addWidget(self.pages)
        self.build_form()
        self.build_result()
        self.setFixedSize(min(764, self.screen().availableGeometry().width() - 24), self.sizeHint().height())
        self.code.setFocus()

    def page(self, title, hint):
        page = QWidget()
        self.pages.addWidget(page)
        box = QVBoxLayout(page)
        box.setContentsMargins(32, 22, 32, 28)
        box.setSpacing(8)
        box.addWidget(label(title, "title"))
        box.addWidget(label(hint))
        box.addSpacing(12)
        return box

    def build_form(self):
        form = self.page("تفعيل جهاز جديد", "الصق الكود المنسوخ من نافذة تثبيت البرنامج على جهاز العميل.")
        self.code = QLineEdit()
        self.code.setAccessibleName("كود الجهاز")
        self.code.setLayoutDirection(Qt.LeftToRight)
        self.code.setPlaceholderText("أدخل الكود المكوّن من 64 خانة")
        self.code.setFixedHeight(48)
        self.code.returnPressed.connect(self.issue)
        self.code.textChanged.connect(self.changed)
        heading = QHBoxLayout()
        heading.addWidget(label("كود الجهاز", "label"))
        heading.addStretch()
        self.count = label("0 / 64", "count")
        self.count.setLayoutDirection(Qt.LeftToRight)
        heading.addWidget(self.count)
        form.addLayout(heading)
        field = QHBoxLayout()
        field.setSpacing(10)
        field.addWidget(self.code, 1)
        field.addWidget(button("لصق", self.paste, "paste"))
        form.addLayout(field)
        self.error = label("", "error")
        self.error.setMinimumHeight(21)
        form.addWidget(self.error)
        self.create = button("إنشاء ملف التفعيل", self.issue, "file", primary=True)
        form.addWidget(self.create)
        form.addSpacing(12)
        tray = QFrame(objectName="tray")
        save = QHBoxLayout(tray)
        save.setContentsMargins(16, 12, 16, 12)
        save.addWidget(QLabel(pixmap=symbol("folder", size=24)))
        text = QVBoxLayout()
        text.setSpacing(2)
        text.addWidget(label("مجلد الحفظ", "label"))
        self.location = label("", "path")
        self.location.setAlignment(Qt.AlignRight | Qt.AlignAbsolute)
        self.show_path(self.location, self.folder)
        text.addWidget(self.location)
        save.addLayout(text, 1)
        save.addWidget(button("تغيير المجلد", self.choose_folder))
        form.addWidget(tray)

    def build_result(self):
        result = self.page(
            "ملف التفعيل جاهز", "أرسل الملف وحده للعميل ليختاره في نافذة التثبيت على نفس الجهاز."
        )
        tray = QFrame(objectName="tray")
        file = QHBoxLayout(tray)
        file.setContentsMargins(20, 18, 20, 18)
        file.addWidget(QLabel(pixmap=symbol("file", "#08745c", 40)))
        info = QVBoxLayout()
        info.addWidget(label("PharmaSys.pharmalic", "brand"))
        self.saved = label("", "path")
        info.addWidget(self.saved)
        file.addLayout(info, 1)
        result.addStretch()
        result.addWidget(tray)
        self.status = label("", "ok")
        result.addWidget(self.status)
        result.addStretch()
        actions = QHBoxLayout()
        self.copy = button("نسخ الملف", self.copy_file, "copy", primary=True)
        actions.addWidget(self.copy, 1)
        actions.addWidget(button("فتح المجلد", self.open_folder, "folder"), 1)
        actions.addWidget(button("جهاز آخر", self.reset, "add"), 1)
        result.addLayout(actions)

    @staticmethod
    def show_path(widget, path, width=500):
        widget.setText("\u200e" + widget.fontMetrics().elidedText(str(path), Qt.ElideMiddle, width))
        widget.setToolTip(str(path))

    def choose_folder(self):
        chosen = QFileDialog.getExistingDirectory(self, "اختر مجلد الحفظ", str(self.folder))
        if chosen:
            self.folder = Path(chosen)
            self.settings.setValue("folder", chosen)
            self.show_path(self.location, self.folder)
            self.error.clear()

    def paste(self):
        text = QApplication.clipboard().text()
        if text.strip():
            self.code.setText(text)
        else:
            self.code.clear()
            self.error.setText("انسخ كود الجهاز أولًا، ثم اضغط على لصق.")
        self.code.setFocus()

    def changed(self, value):
        compact = "".join(value.split()).upper()
        if compact != value:
            self.code.setText(compact)
            return
        if bool(compact) != bool(self.code.styleSheet()):
            self.code.setStyleSheet("font-family: Consolas" if compact else "")
        self.count.setText(f"{len(compact)} / 64")
        self.error.clear()
        if len(compact) > 64 or any(c not in "0123456789ABCDEF" for c in compact):
            self.error.setText("الكود يقبل 64 خانة فقط من الأرقام من 0 إلى 9 والحروف من A إلى F.")

    def issue(self):
        try:
            device = issuer.normalize_device(self.code.text())
        except ValueError:
            self.error.setText(
                "انسخ الكود كاملًا. يجب أن يتكوّن من 64 خانة من الأرقام من 0 إلى 9 والحروف من A إلى F."
            )
            self.code.setFocus()
            self.code.selectAll()
            return
        self.error.clear()
        self.pages.setEnabled(False)
        self.create.setText("جارٍ توقيع الملف…")
        self.job = IssueJob(device, self.folder)
        self.job.finished.connect(self.finished)
        self.job.start()

    def finished(self):
        self.pages.setEnabled(True)
        self.create.setText("إنشاء ملف التفعيل")
        if self.job.output is None:
            self.error.setText(self.job.error)
            self.code.setFocus()
            return
        self.show_path(self.saved, self.job.output.parent, self.width() - 172)
        self.status.setText("تم حفظ الملف والتحقق من توقيعه.")
        self.pages.setCurrentIndex(1)
        self.copy.setFocus()

    def copy_file(self):
        if not self.job.output.is_file():
            self.status.setText("الملف غير موجود. أعد إدخال الكود لإنشائه مرة أخرى.")
            return
        data = QMimeData()
        data.setUrls([QUrl.fromLocalFile(str(self.job.output))])
        QApplication.clipboard().setMimeData(data)
        self.status.setText("تم نسخ الملف. تقدر تلصقه في المحادثة الآن.")

    def open_folder(self):
        if not QDesktopServices.openUrl(QUrl.fromLocalFile(str(self.job.output.parent))):
            self.status.setText("تعذّر فتح المجلد. تحقق من مسار الحفظ.")

    def reset(self):
        self.pages.setCurrentIndex(0)
        self.code.clear()
        self.code.setFocus()

    def closeEvent(self, event):
        if self.job and self.job.isRunning():
            event.ignore()
        else:
            super().closeEvent(event)


if __name__ == "__main__":
    app = QApplication(sys.argv)
    app.setWindowIcon(QIcon(str(issuer.DESKTOP / "assets/pharmasys.ico")))
    window = KeyGen()
    window.show()
    sys.exit(app.exec())
