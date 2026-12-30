"""
Quiz Picker - Kontroler Gestur Tangan Python (OpenCV + MediaPipe + Socket.IO)
Pemetaan jari: 1 telunjuk = A, 2 jari = B, 3 jari = C, 4 atau 5 jari = D.
Tahan gestur selama 1.5 detik untuk mengunci jawaban ke layar guru.
"""

import os
import sys
import time

try:
    import cv2
    import mediapipe as mp
    import socketio
except ImportError:
    print("\n[!] Dependensi belum terpasang. Jalankan: pip install -r requirements.txt\n")
    sys.exit(1)

sio = socketio.Client(reconnection=True, reconnection_attempts=5, reconnection_delay=2)

SERVER_URL = "http://localhost:3000"
ROOM_CODE = "QUIZ-DEMO"
HOST_TOKEN = os.environ.get("QUIZ_HOST_TOKEN", "").strip()
is_connected = False


@sio.event
def connect():
    global is_connected
    is_connected = True
    print(f"\n[+] Terhubung ke server: {SERVER_URL}")


@sio.event
def disconnect():
    global is_connected
    is_connected = False
    print("\n[-] Terputus dari server.")


@sio.on("spin_completed")
def on_spin_completed(data):
    winner_name = data.get("winner", {}).get("name", "Peserta")
    question = data.get("question", {}).get("text", "")
    print(f"\n[*] Pemenang terpilih: {winner_name}")
    if question:
        print(f"    Pertanyaan: {question}")
    print("    Tunjukkan 1-4 jari di depan kamera untuk menjawab.")


def connect_to_server():
    try:
        sio.connect(SERVER_URL, wait_timeout=3)
    except Exception as err:
        print(f"[!] Belum terhubung ke {SERVER_URL} ({err}). Mode lokal aktif.")


mp_hands = mp.solutions.hands
mp_draw = mp.solutions.drawing_utils
hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=1,
    min_detection_confidence=0.65,
    min_tracking_confidence=0.6,
)


def is_finger_extended(lm, tip_idx, pip_idx, mcp_idx):
    # Compare distance from wrist so slightly tilted hands stay accurate.
    wrist = lm[0]
    d_tip = ((lm[tip_idx].x - wrist.x) ** 2 + (lm[tip_idx].y - wrist.y) ** 2) ** 0.5
    d_pip = ((lm[pip_idx].x - wrist.x) ** 2 + (lm[pip_idx].y - wrist.y) ** 2) ** 0.5
    d_mcp = ((lm[mcp_idx].x - wrist.x) ** 2 + (lm[mcp_idx].y - wrist.y) ** 2) ** 0.5
    return d_tip > d_pip * 1.06 and d_tip > d_mcp * 1.25


def classify_hand_gesture(lm):
    index_up = is_finger_extended(lm, 8, 6, 5)
    middle_up = is_finger_extended(lm, 12, 10, 9)
    ring_up = is_finger_extended(lm, 16, 14, 13)
    pinky_up = is_finger_extended(lm, 20, 18, 17)

    thumb_dist = ((lm[4].x - lm[17].x) ** 2 + (lm[4].y - lm[17].y) ** 2) ** 0.5
    thumb_base = ((lm[2].x - lm[17].x) ** 2 + (lm[2].y - lm[17].y) ** 2) ** 0.5
    thumb_up = thumb_dist > thumb_base * 1.25

    count = sum([index_up, middle_up, ring_up, pinky_up])

    if count == 1 and index_up:
        return "A", 1, "1 Jari -> Pilihan A"
    if count == 2 and index_up and middle_up:
        return "B", 2, "2 Jari -> Pilihan B"
    if count == 3:
        return "C", 3, "3 Jari -> Pilihan C"
    if count == 4 and thumb_up:
        return "D", 5, "Telapak terbuka -> Pilihan D"
    if count == 4:
        return "D", 4, "4 Jari -> Pilihan D"
    return None, count, "Belum terdeteksi"


def draw_hud(frame, option, label, progress, is_locked, room_code):
    h, w, _ = frame.shape

    cv2.rectangle(frame, (0, 0), (w, 58), (61, 51, 91), -1)
    cv2.putText(frame, "QUIZ PICKER - GESTUR TANGAN", (15, 25),
                cv2.FONT_HERSHEY_SIMPLEX, 0.65, (149, 200, 243), 2, cv2.LINE_AA)
    conn_text = f"SERVER: {'ONLINE' if is_connected else 'OFFLINE'} | ROOM: {room_code}"
    conn_color = (194, 224, 142) if is_connected else (155, 163, 245)
    cv2.putText(frame, conn_text, (15, 47),
                cv2.FONT_HERSHEY_SIMPLEX, 0.45, conn_color, 1, cv2.LINE_AA)

    chips = [
        ("1=A", (248, 205, 152)),
        ("2=B", (248, 168, 198)),
        ("3=C", (194, 224, 142)),
        ("4=D", (155, 163, 245)),
    ]
    chip_x = max(290, w - 280)
    for text, col in chips:
        cv2.putText(frame, text, (chip_x, 34), cv2.FONT_HERSHEY_SIMPLEX, 0.55, col, 2, cv2.LINE_AA)
        chip_x += 68

    card_y = h - 92
    cv2.rectangle(frame, (12, card_y), (w - 12, h - 12), (49, 40, 75), -1)
    cv2.rectangle(frame, (12, card_y), (w - 12, h - 12), (149, 200, 243), 2)

    if option:
        color = (194, 224, 142) if is_locked else (149, 200, 243)
        status_text = f"Terkunci: Opsi {option}" if is_locked else label
        cv2.putText(frame, status_text, (26, card_y + 34),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, color, 2, cv2.LINE_AA)
        bar_w = w - 56
        bar_x = 26
        bar_y = card_y + 52
        cv2.rectangle(frame, (bar_x, bar_y), (bar_x + bar_w, bar_y + 14), (75, 64, 109), -1)
        fill_w = int(bar_w * (progress / 100.0))
        cv2.rectangle(frame, (bar_x, bar_y), (bar_x + fill_w, bar_y + 14), color, -1)
        cv2.putText(frame, f"{int(progress)}%", (bar_x + bar_w - 44, bar_y + 11),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.4, (245, 241, 250), 1, cv2.LINE_AA)
    else:
        cv2.putText(frame, "Arahkan 1-4 jari ke kamera guru (1=A, 2=B, 3=C, 4=D).",
                    (26, card_y + 46), cv2.FONT_HERSHEY_SIMPLEX, 0.56, (206, 197, 223), 1, cv2.LINE_AA)


def main():
    global ROOM_CODE, SERVER_URL, HOST_TOKEN
    if len(sys.argv) > 1:
        ROOM_CODE = sys.argv[1].strip().upper()
    if len(sys.argv) > 2:
        SERVER_URL = sys.argv[2].strip().rstrip("/")
    if len(sys.argv) > 3:
        HOST_TOKEN = sys.argv[3].strip()

    print(f"\nQuiz Picker Python Gesture Controller | Room: {ROOM_CODE} | Server: {SERVER_URL}")
    if not HOST_TOKEN:
        print("[!] HOST_TOKEN kosong. Isi argumen ke-3 atau env QUIZ_HOST_TOKEN agar server mengizinkan kirim gestur.")
    connect_to_server()

    cap = cv2.VideoCapture(0)
    if not cap.isOpened():
        print("[!] Gagal membuka webcam laptop.")
        return

    cap.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)

    current_option = None
    hold_start_time = None
    hold_duration = 1.5
    is_locked = False

    print("Kamera aktif. Tekan Q atau ESC untuk keluar. Tombol 1-4 mengirim opsi manual.\n")

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break

            frame = cv2.flip(frame, 1)
            rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
            results = hands.process(rgb)

            detected_opt = None
            detected_label = ""
            finger_count = 0
            progress = 0.0

            if results.multi_hand_landmarks:
                hand_landmarks = results.multi_hand_landmarks[0]
                mp_draw.draw_landmarks(
                    frame,
                    hand_landmarks,
                    mp_hands.HAND_CONNECTIONS,
                    mp_draw.DrawingSpec(color=(149, 200, 243), thickness=3, circle_radius=3),
                    mp_draw.DrawingSpec(color=(248, 205, 152), thickness=3, circle_radius=4),
                )
                detected_opt, finger_count, detected_label = classify_hand_gesture(hand_landmarks.landmark)

            if detected_opt:
                if current_option == detected_opt:
                    if hold_start_time is None:
                        hold_start_time = time.time()
                    progress = min(100.0, ((time.time() - hold_start_time) / hold_duration) * 100.0)
                    if progress >= 100.0 and not is_locked:
                        is_locked = True
                        print(f"[Terkunci] Pilihan {detected_opt}")
                        if is_connected:
                            try:
                                sio.emit("host_submit_gesture_answer", {
                                    "roomCode": ROOM_CODE,
                                    "hostToken": HOST_TOKEN,
                                    "option": detected_opt,
                                    "fingers": finger_count,
                                    "gestureLabel": f"Python Gestur: Opsi {detected_opt}",
                                })
                            except Exception as err:
                                print(f"[!] Gagal mengirim: {err}")
                else:
                    current_option = detected_opt
                    hold_start_time = time.time()
                    is_locked = False
            else:
                current_option = None
                hold_start_time = None
                is_locked = False

            draw_hud(frame, current_option, detected_label, progress, is_locked, ROOM_CODE)
            cv2.imshow("Quiz Picker - Kamera Guru", frame)

            key = cv2.waitKey(1) & 0xFF
            if key in (27, ord("q")):
                break
            if key in (ord("1"), ord("2"), ord("3"), ord("4")):
                chosen = {"1": "A", "2": "B", "3": "C", "4": "D"}[chr(key)]
                print(f"[Manual] Pilihan {chosen}")
                if is_connected:
                    sio.emit("host_submit_gesture_answer", {
                        "roomCode": ROOM_CODE,
                        "hostToken": HOST_TOKEN,
                        "option": chosen,
                        "gestureLabel": f"Shortcut Keyboard: Opsi {chosen}",
                    })
    finally:
        cap.release()
        cv2.destroyAllWindows()
        if is_connected:
            sio.disconnect()


if __name__ == "__main__":
    main()
