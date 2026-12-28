import { Modal, ModalProps } from 'react-native';
import { useMissionActive } from '../lib/missionOverlay';

// 앱의 일반 모달 — 알람 미션이 떠 있는 동안은 숨겨 미션 화면이 뜰 자리를 비운다.
export default function AppModal(props: ModalProps) {
  const mission = useMissionActive();
  return <Modal {...props} visible={!!props.visible && !mission} />;
}
