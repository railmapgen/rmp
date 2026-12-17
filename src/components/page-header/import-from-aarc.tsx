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
import { logger } from '@railmapgen/rmg-runtime';
import { MultiDirectedGraph } from 'graphology';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { EdgeAttributes, GraphAttributes, NodeAttributes, StnId } from '../../constants/constants';
import { StationType } from '../../constants/stations';
import { useRootDispatch, useRootSelector } from '../../redux';
import { replaceProject } from '../../redux/project-history';
import { autoPopulateTransfer, changeStationsTypeInBatch } from '../../util/change-types';
import { ConversionReport, detectArchiveFormat } from '../../util/archive-conversion';
import { maxEventTime, normalizeBarc } from '../../util/barc-normalize';
import { convertBarcToRmp } from '../../util/barc-timeline';
import { convertAARCToRmp, StationTypeOption, stationTypeOptions } from '../../util/import-from-aarc';
import ConversionReportView from './conversion-report';

interface ImportFromAarcProps {
    isOpen: boolean;
    onClose: () => void;
}

const DAY_MS = 86400000;

const formatDate = (ms: number) => {
    const date = new Date(ms);
    if (Number.isNaN(date.valueOf())) return '';
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** Distinct event dates (descending) offered as BARC snapshot candidates. */
const collectBarcDateOptions = (text: string): string[] => {
    try {
        const report: ConversionReport = {
            sourceFormat: 'barc',
            targetFormat: 'rmp',
            counts: { nodes: 0, edges: 0, definitions: 0, events: 0 },
            warnings: [],
            dropped: [],
            approximated: [],
            unsupported: [],
        };
        const normalized = normalizeBarc(JSON.parse(text), report);
        const times = new Set<number>(
            (normalized.historySegments ?? [])
                .map(segment => segment.resolvedTime)
                .filter((time): time is number => time !== undefined && Number.isFinite(time))
        );
        times.add(maxEventTime(normalized));
        return [...times]
            .filter(time => time > 0)
            .sort((a, b) => b - a)
            .slice(0, 20)
            .map(formatDate)
            .filter(Boolean);
    } catch {
        return [];
    }
};

export default function ImportFromAarc({ isOpen, onClose }: ImportFromAarcProps) {
    const dispatch = useRootDispatch();
    const { t } = useTranslation();
    const { mapEnabled, mapStyle } = useRootSelector(state => state.param.present);
    const [text, setText] = React.useState('');
    const [step, setStep] = React.useState<1 | 2>(1);
    const [mode, setMode] = React.useState<StationTypeOption>(StationTypeOption.Suzhou);
    const [isBarc, setIsBarc] = React.useState(false);
    const [report, setReport] = React.useState<ConversionReport | null>(null);
    const [asOf, setAsOf] = React.useState('auto');
    const [downloadIcons, setDownloadIcons] = React.useState(true);
    const [applyStyleSlices, setApplyStyleSlices] = React.useState(true);
    const [dateOptions, setDateOptions] = React.useState<string[]>([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const graphNew = React.useRef<MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes> | null>(null);

    const [nodeCount, setNodeCount] = React.useState(0);
    const [edgeCount, setEdgeCount] = React.useState(0);
    const [lineCount, setLineCount] = React.useState(0);
    const [datedLineCount, setDatedLineCount] = React.useState(0);

    const runConversion = React.useCallback(
        async (sourceText: string, barc: boolean) => {
            setIsLoading(true);
            let converted = false;
            try {
                const candidate = new MultiDirectedGraph<NodeAttributes, EdgeAttributes, GraphAttributes>();
                if (barc) {
                    const asOfMs = asOf === 'auto' ? undefined : new Date(`${asOf}T00:00:00`).getTime();
                    const { report: conversionReport } = await convertBarcToRmp(sourceText, candidate, {
                        asOf: Number.isFinite(asOfMs) ? asOfMs : undefined,
                        downloadIcons,
                        applyStyleSlices,
                    });
                    setReport(conversionReport);
                } else {
                    convertAARCToRmp(sourceText, candidate);
                    setReport(null);
                }
                graphNew.current = candidate;
                const lines = candidate.getAttribute('lineDefinitions') ?? [];
                setNodeCount(candidate.order);
                setEdgeCount(candidate.size);
                setLineCount(lines.length);
                setDatedLineCount(lines.filter(line => line.openingDate).length);
                converted = true;
            } catch (error) {
                logger.error(
                    'ImportFromAarc.runConversion():: Error occurred while importing data from other tools',
                    error
                );
                graphNew.current = null;
                setReport(null);
                setNodeCount(0);
                setEdgeCount(0);
                setLineCount(0);
                setDatedLineCount(0);
            } finally {
                setIsLoading(false);
            }
            return converted;
        },
        [asOf, downloadIcons, applyStyleSlices]
    );

    const handleImport = () => {
        if (!text.trim()) return;
        let barc = false;
        try {
            barc = detectArchiveFormat(JSON.parse(text)) === 'barc';
        } catch {
            barc = false;
        }
        setIsBarc(barc);
        if (barc) {
            setDateOptions(collectBarcDateOptions(text));
            setAsOf('auto');
        } else {
            setDateOptions([]);
        }
        void runConversion(text, barc);
        setStep(2);
    };

    // Re-run the conversion when BARC options change while reviewing the preview.
    React.useEffect(() => {
        if (step === 2 && isBarc) {
            void runConversion(text, true);
        }
    }, [asOf, downloadIcons, applyStyleSlices]);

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
        graphNew.current = null;
        setText('');
        setStep(1);
        onClose();
    };

    const handlePrevious = () => {
        graphNew.current = null;
        setText('');
        setReport(null);
        setStep(1);
    };

    const handleClose = () => {
        graphNew.current = null;
        setText('');
        setReport(null);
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

    const barcFields: RmgFieldsField[] = [
        {
            type: 'select',
            label: t('header.open.otherPlatform.asOf'),
            value: asOf,
            options: {
                auto: t('header.open.otherPlatform.asOfAuto'),
                ...Object.fromEntries(dateOptions.map(date => [date, date])),
            },
            onChange: value => setAsOf(value as string),
        },
        {
            type: 'switch',
            label: t('header.open.otherPlatform.downloadIcons'),
            isChecked: downloadIcons,
            onChange: value => setDownloadIcons(value as boolean),
        },
        {
            type: 'switch',
            label: t('header.open.otherPlatform.applyStyleSlices'),
            isChecked: applyStyleSlices,
            onChange: value => setApplyStyleSlices(value as boolean),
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
                                        {isBarc
                                            ? t('header.open.otherPlatform.detectedBarc')
                                            : t('header.open.otherPlatform.detected', { x: nodeCount, y: edgeCount })}
                                    </Text>
                                    {!isBarc && (
                                        <Text fontSize="sm">
                                            {t('header.open.otherPlatform.lineMetadata', {
                                                x: lineCount,
                                                y: datedLineCount,
                                            })}
                                        </Text>
                                    )}
                                    <RmgFields fields={modeFields} />
                                    {isBarc && (
                                        <>
                                            <RmgFields fields={barcFields} minW="full" />
                                            {report && (
                                                <VStack align="stretch" spacing={1}>
                                                    <Text fontSize="sm" fontWeight="bold">
                                                        {t('header.open.otherPlatform.reportTitle')}
                                                    </Text>
                                                    <ConversionReportView report={report} />
                                                </VStack>
                                            )}
                                        </>
                                    )}
                                    {isLoading && (
                                        <Text fontSize="sm" color="gray.500">
                                            ...
                                        </Text>
                                    )}
                                </VStack>
                            </ModalBody>
                            <ModalFooter>
                                <Button variant="outline" mr={3} onClick={handlePrevious}>
                                    {t('header.open.otherPlatform.previous')}
                                </Button>
                                <Button colorScheme="red" onClick={confirmImport} isDisabled={isLoading}>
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
