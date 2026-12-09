import {
    Button,
    Circle,
    HStack,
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
import { RmgFields, RmgFieldsField } from '@railmapgen/rmg-components';
import rmgRuntime, { logger } from '@railmapgen/rmg-runtime';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { EdgeAttributes, Events, GraphAttributes, NodeAttributes, StnId } from '../../constants/constants';
import { StationType } from '../../constants/stations';
import { useRootDispatch, useRootSelector } from '../../redux';
import { replaceProject } from '../../redux/project-history';
import { autoPopulateTransfer, changeStationsTypeInBatch } from '../../util/change-types';
import { convertAARCToRmp, StationTypeOption, stationTypeOptions } from '../../util/import-from-aarc';

interface ImportFromAarcProps {
    isOpen: boolean;
    onClose: () => void;
}

export default function ImportFromAarc({ isOpen, onClose }: ImportFromAarcProps) {
    const dispatch = useRootDispatch();
    const { t } = useTranslation();
    const { mapEnabled, mapStyle } = useRootSelector(state => state.param.present);
    const {
        telemetry: { project: isAllowProjectTelemetry },
    } = useRootSelector(state => state.app);
    const [text, setText] = React.useState('');
    const [step, setStep] = React.useState<1 | 2>(1);
    const [mode, setMode] = React.useState<StationTypeOption>(StationTypeOption.Suzhou);
    const graphNew = React.useRef<MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes> | null>(null);

    const [nodeCount, setNodeCount] = React.useState(0);
    const [edgeCount, setEdgeCount] = React.useState(0);
    const [lineCount, setLineCount] = React.useState(0);
    const [datedLineCount, setDatedLineCount] = React.useState(0);

    const handleImport = () => {
        if (!text.trim()) return;

        try {
            const candidate = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
            convertAARCToRmp(text, candidate);
            graphNew.current = candidate;
            const lines = candidate.getAttribute('lineDefinitions') ?? [];
            setNodeCount(candidate.order);
            setEdgeCount(candidate.size);
            setLineCount(lines.length);
            setDatedLineCount(lines.filter(line => line.openingDate).length);
        } catch (error) {
            logger.error('ImportFromAarc.handleImport():: Error occurred while importing data from other tools', error);
            graphNew.current = null;
            setNodeCount(0);
            setEdgeCount(0);
            setLineCount(0);
            setDatedLineCount(0);
        }

        setStep(2);
    };

    const confirmImport = () => {
        const candidate = graphNew.current;
        if (!candidate) return;
        changeStationsTypeInBatch(
            candidate,
            StationType.SuzhouRTBasic,
            stationTypeOptions[mode].basic,
            candidate.nodes().filter(id => id.startsWith('stn_')) as StnId[]
        );
        changeStationsTypeInBatch(
            candidate,
            StationType.SuzhouRTInt,
            stationTypeOptions[mode].int,
            candidate.nodes().filter(id => id.startsWith('stn_')) as StnId[]
        );
        candidate
            .nodes()
            .filter(id => id.startsWith('stn_'))
            .forEach(id => {
                autoPopulateTransfer(candidate, id as StnId);
            });
        dispatch(
            replaceProject({
                mapEnabled,
                graph: candidate.export(),
                mapStyle,
                svgViewBoxZoom: 100,
                svgViewBoxMin: { x: 0, y: 0 },
            })
        );
        if (rmgRuntime.isAllowAnalytics()) {
            rmgRuntime.event(Events.IMPORT_AARC, {
                stationTypeOption: mode,
                ...(isAllowProjectTelemetry
                    ? {
                          numberOfNodes: candidate.order,
                          numberOfEdges: candidate.size,
                          hasOpeningDates: datedLineCount > 0,
                      }
                    : {}),
            });
        }
        graphNew.current = null;
        setText('');
        setStep(1);
        onClose();
    };

    const handlePrevious = () => {
        graphNew.current = null;
        setText('');
        setStep(1);
    };

    const handleClose = () => {
        graphNew.current = null;
        setText('');
        setStep(1);
        onClose();
    };

    const modeOptions: Record<string, string> = Object.values(StationTypeOption).reduce<Record<string, string>>(
        (acc, v) => {
            acc[v] = t(`header.open.otherPlatform.mode.${v}`);
            return acc;
        },
        {}
    );

    const modeFields: RmgFieldsField[] = [
        {
            type: 'select',
            label: t('header.open.otherPlatform.mode.desc'),
            value: mode,
            options: modeOptions,
            onChange: value => setMode(value as StationTypeOption),
        },
    ];

    return (
        <Modal isOpen={isOpen} onClose={handleClose} size="lg" isCentered>
            <ModalOverlay />
            <ModalContent>
                <ModalHeader>{t('header.open.otherPlatform.title')}</ModalHeader>
                <ModalCloseButton onClick={handleClose} />
                <ModalBody pb={0}>
                    <HStack justify="center" spacing={8} mb={2}>
                        <HStack>
                            <Circle size="8" bg={step === 1 ? 'blue.500' : 'gray.300'} color="white" fontWeight="bold">
                                1
                            </Circle>
                            <Text fontSize="sm" color={step === 1 ? 'blue.500' : 'gray.500'}>
                                {t('header.open.otherPlatform.step1')}
                            </Text>
                        </HStack>
                        <HStack>
                            <Circle size="8" bg={step === 2 ? 'blue.500' : 'gray.300'} color="white" fontWeight="bold">
                                2
                            </Circle>
                            <Text fontSize="sm" color={step === 2 ? 'blue.500' : 'gray.500'}>
                                {t('header.open.otherPlatform.step2')}
                            </Text>
                        </HStack>
                    </HStack>
                </ModalBody>
                {step === 1 && (
                    <>
                        <ModalBody pt={2}>
                            <VStack align="stretch" spacing={4}>
                                <Text fontSize="sm" color="gray.500">
                                    {t('header.open.otherPlatform.desc')}
                                </Text>
                                <input
                                    type="file"
                                    accept="application/json,.json"
                                    onChange={e => {
                                        const file = e.target.files?.[0];
                                        if (!file) return;
                                        const reader = new FileReader();
                                        reader.onload = () => {
                                            const result = reader.result as string | ArrayBuffer | null;
                                            if (!result) return;
                                            try {
                                                const parsed = JSON.parse(String(result));
                                                setText(JSON.stringify(parsed, null, 2));
                                            } catch {
                                                setText(String(result));
                                            }
                                        };
                                        reader.readAsText(file);
                                    }}
                                    aria-label={t('Upload JSON file')}
                                />
                            </VStack>
                        </ModalBody>
                        <ModalFooter>
                            <Button colorScheme="blue" onClick={handleImport} isDisabled={!text.trim()}>
                                {t('header.open.otherPlatform.next')}
                            </Button>
                        </ModalFooter>
                    </>
                )}
                {step === 2 &&
                    (nodeCount > 0 || edgeCount > 0 ? (
                        <>
                            <ModalBody pt={2}>
                                <VStack align="stretch" spacing={4}>
                                    <Text fontSize="md">
                                        {t('header.open.otherPlatform.detected', { x: nodeCount, y: edgeCount })}
                                    </Text>
                                    <Text fontSize="sm">
                                        {t('header.open.otherPlatform.lineMetadata', {
                                            x: lineCount,
                                            y: datedLineCount,
                                        })}
                                    </Text>
                                    <RmgFields fields={modeFields} />
                                </VStack>
                            </ModalBody>
                            <ModalFooter>
                                <Button variant="outline" mr={3} onClick={handlePrevious}>
                                    {t('header.open.otherPlatform.previous')}
                                </Button>
                                <Button colorScheme="red" onClick={confirmImport}>
                                    {t('header.open.otherPlatform.confirm')}
                                </Button>
                            </ModalFooter>
                        </>
                    ) : (
                        <>
                            <ModalBody pt={2}>
                                <VStack align="stretch" spacing={4}>
                                    <Text fontSize="md">{t('header.open.otherPlatform.error')}</Text>
                                </VStack>
                            </ModalBody>
                            <ModalFooter>
                                <Button variant="outline" onClick={handlePrevious}>
                                    {t('previous')}
                                </Button>
                            </ModalFooter>
                        </>
                    ))}
            </ModalContent>
        </Modal>
    );
}
