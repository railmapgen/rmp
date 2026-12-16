import {
    Alert,
    AlertIcon,
    Button,
    Modal,
    ModalBody,
    ModalCloseButton,
    ModalContent,
    ModalFooter,
    ModalHeader,
    ModalOverlay,
    Text,
    VStack,
} from '@chakra-ui/react';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { ConversionReport } from '../../util/archive-conversion';
import ConversionReportView from '../page-header/conversion-report';

export interface PendingArchiveImport {
    kind: 'rmh' | 'barc';
    name: string;
    nodeCount: number;
    edgeCount: number;
    eventCount: number;
    report: ConversionReport;
}

interface TimelineArchiveImportModalProps {
    pending?: PendingArchiveImport;
    /** True when the import replaces the timeline of the currently open project. */
    replacesTimeline: boolean;
    isLoading: boolean;
    onClose: () => void;
    onImport: () => void;
}

/**
 * Confirmation dialog over an already-converted RMH/BARC archive (mirrors
 * TimelineRmpImportModal, but shows the conversion report instead of the
 * applyLineInformation checkbox, which is specific to painter saves).
 */
export default function TimelineArchiveImportModal({
    pending,
    replacesTimeline,
    isLoading,
    onClose,
    onImport,
}: TimelineArchiveImportModalProps) {
    const { t } = useTranslation();
    if (!pending) return null;

    return (
        <Modal isOpen onClose={onClose} size="lg" isCentered>
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>{t('header.timelinePage.archiveImport.title')}</ModalHeader>
                <ModalCloseButton onClick={onClose} />
                <ModalBody pb={2}>
                    <VStack align="stretch" spacing={3}>
                        <Text fontSize="md">
                            {pending.kind === 'rmh'
                                ? t('header.timelinePage.archiveImport.detectedRmh', {
                                      nodes: pending.nodeCount,
                                      edges: pending.edgeCount,
                                      events: pending.eventCount,
                                  })
                                : t('header.timelinePage.archiveImport.detectedBarc', {
                                      nodes: pending.nodeCount,
                                      edges: pending.edgeCount,
                                      events: pending.eventCount,
                                  })}
                        </Text>
                        <ConversionReportView report={pending.report} />
                        {replacesTimeline && (
                            <Alert status="warning" borderRadius="md">
                                <AlertIcon />
                                {t('header.timelinePage.archiveImport.replaceTimeline')}
                            </Alert>
                        )}
                    </VStack>
                </ModalBody>
                <ModalFooter>
                    <Button variant="outline" mr={3} onClick={onClose}>
                        {t('cancel')}
                    </Button>
                    <Button colorScheme="teal" onClick={onImport} isLoading={isLoading}>
                        {t('header.timelinePage.archiveImport.import')}
                    </Button>
                </ModalFooter>
            </ModalContent>
        </Modal>
    );
}
